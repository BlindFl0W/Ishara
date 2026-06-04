import { useState, useEffect, useCallback, useRef } from 'react';
import type {
  RoomOptions,
  DisconnectReason,
} from 'livekit-client';

// ─── Reaction data shape sent over LiveKit data channel ──────────────────────
export interface ReactionPayload {
  emoji: string;
  senderName: string;
}
import {
  Room,
  RoomEvent,
  ConnectionState,
  RemoteParticipant,
  LocalParticipant,
  Participant,
  VideoPresets,
} from 'livekit-client';

/**
 * Metadata we store on a participant (e.g., for hand raises).
 */
export interface ParticipantMetadata {
  handRaised?: boolean;
}

export function parseMetadata(raw: string | undefined): ParticipantMetadata {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as ParticipantMetadata;
  } catch {
    return {};
  }
}

/**
 * Props for the useLiveKitRoom hook.
 */
interface UseLiveKitRoomProps {
  /** The LiveKit WebSocket URL (e.g., "ws://localhost:7880") */
  url: string;
  /** The signed JWT access token from our backend */
  token: string;
  /** Initial mic state from the pre-join lobby */
  initialMicOn?: boolean;
  /** Initial cam state from the pre-join lobby */
  initialCamOn?: boolean;
  /** Called when a disconnect happens that the meeting should know about */
  onDisconnected?: (reason?: DisconnectReason) => void;
  /** Called when a remote participant sends a reaction */
  onReactionReceived?: (reaction: ReactionPayload) => void;
  /** Display name of the local user (used when sending reactions) */
  localDisplayName?: string;
}

/**
 * Return type of the useLiveKitRoom hook.
 */
export interface UseLiveKitRoomReturn {
  room: Room | null;
  connectionState: ConnectionState;
  localParticipant: LocalParticipant | null;
  remoteParticipants: RemoteParticipant[];
  isMicEnabled: boolean;
  isCamEnabled: boolean;
  isScreenShareEnabled: boolean;
  toggleMic: () => Promise<void>;
  toggleCam: () => Promise<void>;
  toggleScreenShare: () => Promise<void>;
  isHandRaised: boolean;
  toggleHandRaise: () => void;
  sendReaction: (emoji: string) => void;
  disconnect: () => void;
}

/**
 * Core hook that replaces useWebRTC.ts and MeetingMediaProvider.
 *
 * Creates a LiveKit Room, connects to the SFU, and exposes:
 * - Local/remote participants (with their tracks)
 * - Media toggle functions (mic, cam, screen share)
 * - Hand raise via participant metadata
 * - Connection state
 *
 * All WebRTC complexity (ICE, SDP, peer connections, track negotiation)
 * is handled internally by livekit-client.
 */
export function useLiveKitRoom({
  url,
  token,
  initialMicOn = false,
  initialCamOn = false,
  onDisconnected,
  onReactionReceived,
  localDisplayName = 'User',
}: UseLiveKitRoomProps): UseLiveKitRoomReturn {
  const [room, setRoom] = useState<Room | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>(
    ConnectionState.Disconnected
  );
  const [remoteParticipants, setRemoteParticipants] = useState<RemoteParticipant[]>([]);
  const [isMicEnabled, setIsMicEnabled] = useState(false);
  const [isCamEnabled, setIsCamEnabled] = useState(false);
  const [isScreenShareEnabled, setIsScreenShareEnabled] = useState(false);
  const [isHandRaised, setIsHandRaised] = useState(false);

  // Use a ref to avoid re-creating the Room on every render
  const roomRef = useRef<Room | null>(null);

  // ─── Sync remote participants from Room ────────────────────────────────
  const syncRemoteParticipants = useCallback((r: Room) => {
    setRemoteParticipants(Array.from(r.remoteParticipants.values()));
  }, []);

  // ─── Sync local media state from Room ──────────────────────────────────
  const syncLocalMediaState = useCallback((r: Room) => {
    const lp = r.localParticipant;
    setIsMicEnabled(lp.isMicrophoneEnabled);
    setIsCamEnabled(lp.isCameraEnabled);
    setIsScreenShareEnabled(lp.isScreenShareEnabled);
  }, []);

  // ─── Connect to LiveKit Room ───────────────────────────────────────────
  useEffect(() => {
    if (!url || !token) return;

    const roomOptions: RoomOptions = {
      adaptiveStream: true,
      dynacast: true,
      videoCaptureDefaults: {
        resolution: VideoPresets.h720.resolution,
      },
    };

    const newRoom = new Room(roomOptions);
    roomRef.current = newRoom;
    setRoom(newRoom);

    // ── Event listeners ──────────────────────────────────────────────────

    // Connection state changes
    newRoom.on(RoomEvent.ConnectionStateChanged, (state: ConnectionState) => {
      setConnectionState(state);
    });

    // Participant joined
    newRoom.on(RoomEvent.ParticipantConnected, () => {
      syncRemoteParticipants(newRoom);
    });

    // Participant left
    newRoom.on(RoomEvent.ParticipantDisconnected, () => {
      syncRemoteParticipants(newRoom);
    });

    // Track subscribed (we get a new audio/video track from a remote participant)
    newRoom.on(RoomEvent.TrackSubscribed, () => {
      syncRemoteParticipants(newRoom);
    });

    // Track unsubscribed
    newRoom.on(RoomEvent.TrackUnsubscribed, () => {
      syncRemoteParticipants(newRoom);
    });

    // Track muted/unmuted (remote participant toggled their mic/cam)
    newRoom.on(RoomEvent.TrackMuted, () => {
      syncRemoteParticipants(newRoom);
    });

    newRoom.on(RoomEvent.TrackUnmuted, () => {
      syncRemoteParticipants(newRoom);
    });

    // Local track published/unpublished
    newRoom.on(RoomEvent.LocalTrackPublished, () => {
      syncLocalMediaState(newRoom);
    });

    newRoom.on(RoomEvent.LocalTrackUnpublished, () => {
      syncLocalMediaState(newRoom);
    });

    // Participant metadata changed (hand raise)
    newRoom.on(
      RoomEvent.ParticipantMetadataChanged,
      (_: string | undefined, participant: Participant) => {
        // Update remote participants list to reflect metadata changes
        syncRemoteParticipants(newRoom);

        // If it's our own metadata that changed, update local hand raise state
        if (participant === newRoom.localParticipant) {
          const meta = parseMetadata(participant.metadata);
          setIsHandRaised(meta.handRaised ?? false);
        }
      }
    );

    // Data messages (used for reactions)
    newRoom.on(RoomEvent.DataReceived, (payload: Uint8Array) => {
      try {
        const text = new TextDecoder().decode(payload);
        const data = JSON.parse(text) as { type: string } & ReactionPayload;
        if (data.type === 'reaction') {
          onReactionReceived?.({ emoji: data.emoji, senderName: data.senderName });
        }
      } catch {
        // ignore malformed data messages
      }
    });

    // Disconnected
    newRoom.on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
      setConnectionState(ConnectionState.Disconnected);
      onDisconnected?.(reason);
    });

    // ── Connect ──────────────────────────────────────────────────────────
    newRoom
      .connect(url, token)
      .then(async () => {
        syncRemoteParticipants(newRoom);
        
        // Apply initial media state requested from lobby
        if (initialMicOn) {
          await newRoom.localParticipant.setMicrophoneEnabled(true);
        }
        if (initialCamOn) {
          await newRoom.localParticipant.setCameraEnabled(true);
        }
        
        syncLocalMediaState(newRoom);
      })
      .catch((err) => {
        console.error('Failed to connect to LiveKit room:', err);
        setConnectionState(ConnectionState.Disconnected);
      });

    // ── Cleanup on unmount ───────────────────────────────────────────────
    return () => {
      newRoom.disconnect();
      roomRef.current = null;
    };
    // We intentionally only run this effect once when url/token are available
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, token]);

  // ─── Media toggle functions ────────────────────────────────────────────

  const toggleMic = useCallback(async () => {
    const r = roomRef.current;
    if (!r) return;
    try {
      await r.localParticipant.setMicrophoneEnabled(!r.localParticipant.isMicrophoneEnabled);
      setIsMicEnabled(r.localParticipant.isMicrophoneEnabled);
    } catch (err) {
      console.error('Failed to toggle microphone:', err);
    }
  }, []);

  const toggleCam = useCallback(async () => {
    const r = roomRef.current;
    if (!r) return;
    try {
      await r.localParticipant.setCameraEnabled(!r.localParticipant.isCameraEnabled);
      setIsCamEnabled(r.localParticipant.isCameraEnabled);
    } catch (err) {
      console.error('Failed to toggle camera:', err);
    }
  }, []);

  const toggleScreenShare = useCallback(async () => {
    const r = roomRef.current;
    if (!r) return;
    try {
      await r.localParticipant.setScreenShareEnabled(!r.localParticipant.isScreenShareEnabled);
      setIsScreenShareEnabled(r.localParticipant.isScreenShareEnabled);
    } catch (err) {
      console.error('Failed to toggle screen share:', err);
    }
  }, []);

  // ─── Hand raise via participant metadata ───────────────────────────────

  const toggleHandRaise = useCallback(() => {
    const r = roomRef.current;
    if (!r) return;

    const currentMeta = parseMetadata(r.localParticipant.metadata);
    const newHandRaised = !currentMeta.handRaised;
    const newMeta: ParticipantMetadata = { ...currentMeta, handRaised: newHandRaised };

    r.localParticipant.setMetadata(JSON.stringify(newMeta));
    setIsHandRaised(newHandRaised);
  }, []);

  // ─── Reaction broadcast via LiveKit data channel ───────────────────────

  const sendReaction = useCallback((emoji: string) => {
    const r = roomRef.current;
    if (!r) return;
    try {
      const payload = JSON.stringify({ type: 'reaction', emoji, senderName: localDisplayName });
      r.localParticipant.publishData(
        new TextEncoder().encode(payload),
        { reliable: true }
      );
    } catch (err) {
      console.error('[LiveKit] Failed to send reaction:', err);
    }
  }, [localDisplayName]);

  // ─── Disconnect function ───────────────────────────────────────────────

  const disconnect = useCallback(() => {
    roomRef.current?.disconnect();
  }, []);

  return {
    room,
    connectionState,
    localParticipant: room?.localParticipant ?? null,
    remoteParticipants,
    isMicEnabled,
    isCamEnabled,
    isScreenShareEnabled,
    toggleMic,
    toggleCam,
    toggleScreenShare,
    isHandRaised,
    toggleHandRaise,
    sendReaction,
    disconnect,
  };
}
