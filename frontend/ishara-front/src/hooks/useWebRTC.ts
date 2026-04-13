import { useEffect, useRef, useState, useCallback } from 'react';
import type { IceServerConfig, SignalMessage } from '../types/meeting.types';
import { SignalType } from '../types/meeting.types';
import { stompService } from '../services/stomp.service';

export interface UseWebRTCProps {
  meetingCode: string;
  localStream: MediaStream | null;
  screenStream: MediaStream | null;
  iceServers: IceServerConfig[];
}

export function useWebRTC({ meetingCode, localStream, screenStream, iceServers }: UseWebRTCProps) {
  // Map of userId -> RTCPeerConnection
  const peerConnectionsRef = useRef<Map<number, RTCPeerConnection>>(new Map());
  // Map of userId -> MediaStream (remote participant's stream)
  const [remoteStreams, setRemoteStreams] = useState<Map<number, MediaStream>>(new Map());

  // Keep refs to current streams so createPeerConnection always reads fresh values
  const localStreamRef = useRef(localStream);
  localStreamRef.current = localStream;
  const screenStreamRef = useRef(screenStream);
  screenStreamRef.current = screenStream;

  // Helper to get raw RTCConfiguration from our DTO
  const getRTCConfig = useCallback((): RTCConfiguration => {
    return {
      iceServers: iceServers.map((server) => ({
        urls: server.urls,
        username: server.username,
        credential: server.credential,
      })),
    };
  }, [iceServers]);

  // Create a peer connection for a specific user
  const createPeerConnection = useCallback(
    (targetUserId: number, isInitiator: boolean) => {
      // If a connection already exists, close and replace it
      const existing = peerConnectionsRef.current.get(targetUserId);
      if (existing) {
        console.log(`[WebRTC] Closing existing PeerConnection for user ${targetUserId}`);
        existing.close();
        peerConnectionsRef.current.delete(targetUserId);
      }

      console.log(`[WebRTC] Creating PeerConnection with user ${targetUserId}, initiator=${isInitiator}`);
      
      const config = getRTCConfig();
      const pc = new RTCPeerConnection(config);

      // Handle ICE Candidates generated locally
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          stompService.sendSignal(meetingCode, {
            type: SignalType.ICE_CANDIDATE,
            targetUserId,
            payload: event.candidate.toJSON(),
          });
        }
      };

      // Handle remote tracks added by the peer
      pc.ontrack = (event) => {
        console.log(`[WebRTC] Received remote track from ${targetUserId}: ${event.track.kind}`);
        setRemoteStreams((prev) => {
          const newMap = new Map(prev);
          const currentStream = newMap.get(targetUserId) || new MediaStream();
          // Replace tracks of same kind to avoid duplicates on renegotiation
          const existingTracks = currentStream.getTracks().filter(t => t.kind === event.track.kind);
          existingTracks.forEach(t => currentStream.removeTrack(t));
          currentStream.addTrack(event.track);
          newMap.set(targetUserId, currentStream);
          return newMap;
        });
      };

      // onnegotiationneeded — fires when tracks are added after initial setup
      // Only the initiator should send offers during renegotiation
      pc.onnegotiationneeded = async () => {
        if (!isInitiator) return; // only the original initiator renegotiates
        try {
          console.log(`[WebRTC] Renegotiating with ${targetUserId}`);
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          stompService.sendSignal(meetingCode, {
            type: SignalType.OFFER,
            targetUserId,
            payload: offer,
          });
        } catch (err) {
          console.error(`[WebRTC] Renegotiation error with ${targetUserId}:`, err);
        }
      };

      // Add current local tracks (if any)
      const currentLocalStream = localStreamRef.current;
      if (currentLocalStream) {
        currentLocalStream.getTracks().forEach((track) => {
          console.log(`[WebRTC] Adding local ${track.kind} track to PC for user ${targetUserId}`);
          pc.addTrack(track, currentLocalStream);
        });
      }

      // Add screen share tracks (if any)
      const currentScreenStream = screenStreamRef.current;
      if (currentScreenStream) {
        currentScreenStream.getTracks().forEach((track) => {
          pc.addTrack(track, currentScreenStream);
        });
      }

      peerConnectionsRef.current.set(targetUserId, pc);
      return pc;
    },
    // Intentionally NOT including localStream/screenStream — we read refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [getRTCConfig, meetingCode]
  );

  // Send an offer to another user
  const sendOffer = useCallback(
    async (targetUserId: number) => {
      const pc = createPeerConnection(targetUserId, true);
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        stompService.sendSignal(meetingCode, {
          type: SignalType.OFFER,
          targetUserId,
          payload: offer,
        });
        console.log(`[WebRTC] Offer sent to ${targetUserId}`);
      } catch (err) {
        console.error(`[WebRTC] Error creating offer for ${targetUserId}:`, err);
      }
    },
    [createPeerConnection, meetingCode]
  );

  // Handle incoming signaling message (offer, answer, or ice candidate)
  const handleSignalingMessage = useCallback(
    async (signal: SignalMessage) => {
      const { senderUserId, type, payload } = signal;
      if (!senderUserId) return;

      let pc = peerConnectionsRef.current.get(senderUserId);

      try {
        if (type === SignalType.OFFER) {
          console.log(`[WebRTC] Received OFFER from ${senderUserId}`);
          // Always create a fresh PC for incoming offers (handles renegotiation too)
          pc = createPeerConnection(senderUserId, false);
          await pc.setRemoteDescription(new RTCSessionDescription(payload as RTCSessionDescriptionInit));
          
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          
          stompService.sendSignal(meetingCode, {
            type: SignalType.ANSWER,
            targetUserId: senderUserId,
            payload: answer,
          });
          console.log(`[WebRTC] Answer sent to ${senderUserId}`);
        } 
        else if (type === SignalType.ANSWER) {
          console.log(`[WebRTC] Received ANSWER from ${senderUserId}`);
          if (pc && pc.signalingState === 'have-local-offer') {
            await pc.setRemoteDescription(new RTCSessionDescription(payload as RTCSessionDescriptionInit));
          } else {
            console.warn(`[WebRTC] Ignoring ANSWER from ${senderUserId} — pc state: ${pc?.signalingState}`);
          }
        } 
        else if (type === SignalType.ICE_CANDIDATE) {
          if (pc && pc.remoteDescription) {
            await pc.addIceCandidate(new RTCIceCandidate(payload as RTCIceCandidateInit));
          } else {
            console.warn(`[WebRTC] Ignoring ICE candidate — no PC or remote description for ${senderUserId}`);
          }
        }
      } catch (err) {
        console.error(`[WebRTC] Error handling signal from ${senderUserId}:`, err);
      }
    },
    [createPeerConnection, meetingCode]
  );

  // Remove a peer connection (when someone leaves)
  const removePeerConnection = useCallback((userId: number) => {
    const pc = peerConnectionsRef.current.get(userId);
    if (pc) {
      pc.close();
      peerConnectionsRef.current.delete(userId);
    }
    setRemoteStreams((prev) => {
      const newMap = new Map(prev);
      newMap.delete(userId);
      return newMap;
    });
  }, []);

  const resetConnections = useCallback(() => {
    peerConnectionsRef.current.forEach((pc) => pc.close());
    peerConnectionsRef.current.clear();
    setRemoteStreams(new Map());
  }, []);

  // ═══════════════════════════════════════════════════════════════════
  // When localStream changes (user toggles mic/cam), update all PCs.
  // Replace existing sender tracks or add new ones.
  // ═══════════════════════════════════════════════════════════════════
  useEffect(() => {
    peerConnectionsRef.current.forEach((pc, targetUserId) => {
      const senders = pc.getSenders();
      
      if (localStream) {
        localStream.getTracks().forEach((track) => {
          // Find a sender that was already sending this kind of track
          const existingKindSender = senders.find(s => s.track?.kind === track.kind);
          if (existingKindSender) {
            // Replace the track in the existing sender (no renegotiation needed)
            existingKindSender.replaceTrack(track).catch(err =>
              console.error(`[WebRTC] replaceTrack failed for ${targetUserId}:`, err)
            );
          } else {
            // No sender for this kind yet — add the track (triggers onnegotiationneeded)
            console.log(`[WebRTC] Adding new ${track.kind} track to PC for ${targetUserId}`);
            pc.addTrack(track, localStream);
          }
        });
      }

      // If localStream has no tracks of a kind (e.g. video turned off), 
      // remove the track from the sender by replacing with null
      ['audio', 'video'].forEach(kind => {
        const hasThatKind = localStream?.getTracks().some(t => t.kind === kind);
        if (!hasThatKind) {
          const sender = senders.find(s => s.track?.kind === kind);
          if (sender) {
            sender.replaceTrack(null).catch(err =>
              console.error(`[WebRTC] replaceTrack(null) failed:`, err)
            );
          }
        }
      });
    });
  }, [localStream]);

  // ═══════════════════════════════════════════════════════════════════
  // Handle Screen share stream updates — adds tracks + renegotiates.
  // ═══════════════════════════════════════════════════════════════════
  useEffect(() => {
    peerConnectionsRef.current.forEach((pc) => {
      if (screenStream) {
        screenStream.getTracks().forEach((track) => {
          const senders = pc.getSenders();
          const exists = senders.find((s) => s.track === track);
          if (!exists) {
            // onnegotiationneeded will be fired automatically by addTrack
            pc.addTrack(track, screenStream);
          }
        });
      }
      // Note: when screen share stops, the tracks are stopped by the provider
      // and the remote side sees the track ended event — no need to remove senders
    });
  }, [screenStream]);

  return {
    remoteStreams,
    sendOffer,
    handleSignalingMessage,
    removePeerConnection,
    resetConnections
  };
}
