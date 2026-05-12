import { useState, useEffect, useCallback, useRef } from 'react';
import { meetingService } from '../services/meeting.service';
import { stompService } from '../services/stomp.service';
import { useWebRTC } from './useWebRTC';
import type { 
  MeetingDetailResponse, 
  MeetingParticipantResponse, 
  ChatMessageResponse,
  IceServerConfig,
} from '../types/meeting.types';
import { MeetingEventType } from '../types/meeting.types';
import { authService } from '../services/auth.service';

interface UseMeetingProps {
  meetingCode: string;
  localStream: MediaStream | null;
  screenStream: MediaStream | null;
  isMicOn: boolean;
  isCamOn: boolean;
  isScreenSharing: boolean;
  stopLocalStream: () => void;
}

export function useMeeting({
  meetingCode,
  localStream,
  screenStream,
  isMicOn,
  isCamOn,
  isScreenSharing,
  stopLocalStream
}: UseMeetingProps) {
  const [meetingState, setMeetingState] = useState<'initializing' | 'connecting' | 'connected' | 'error' | 'ended'>('initializing');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  
  const [meetingDetail, setMeetingDetail] = useState<MeetingDetailResponse | null>(null);
  const [participants, setParticipants] = useState<MeetingParticipantResponse[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessageResponse[]>([]);
  const [iceServers, setIceServers] = useState<IceServerConfig[]>([]);
  const [currentUserId, setCurrentUserId] = useState<number | null>(null);

  // Refs to track current values in the cleanup effect without making it re-run on state changes
  const meetingStateRef = useRef<'initializing' | 'connecting' | 'connected' | 'error' | 'ended'>('initializing');
  const meetingCodeRef = useRef(meetingCode);
  meetingStateRef.current = meetingState;
  meetingCodeRef.current = meetingCode;

  // Use WebRTC hook
  const { 
    remoteStreams, 
    sendOffer, 
    handleSignalingMessage, 
    removePeerConnection,
    resetConnections 
  } = useWebRTC({
    meetingCode,
    localStream,
    screenStream,
    iceServers
  });

  // Fetch initial meeting details and user info
  useEffect(() => {
    let active = true;

    const init = async () => {
      try {
        const user = await authService.getCurrentUser();
        if (active) setCurrentUserId(user.id);

        const [detailData, iceData, chatData] = await Promise.all([
          meetingService.getMeetingDetail(meetingCode),
          meetingService.getIceServers(),
          meetingService.getChatHistory(meetingCode)
        ]);

        if (!active) return;

        setMeetingDetail(detailData);
        setParticipants(detailData.participants);
        setIceServers(iceData);
        setChatMessages(chatData);
        setMeetingState('connecting');

        // Connect STOMP
        const token = localStorage.getItem('accessToken');
        if (token) {
          stompService.connect(
            token,
            () => {
              setMeetingState('connected');
              stompService.sendJoin(meetingCode);
            },
            (err) => {
              setErrorMsg(err);
              setMeetingState('error');
            }
          );
        } else {
          setErrorMsg('Not authenticated');
          setMeetingState('error');
        }
      } catch (err: unknown) {
        if (!active) return;
        console.error('Failed to init meeting:', err);
        setErrorMsg((err as Error).message || 'Failed to join meeting');
        setMeetingState('error');
      }
    };

    init();

    return () => {
      active = false;
    };
  }, [meetingCode]);

  // Keep refs to WebRTC callbacks so the subscription effect doesn't re-run when they change
  const sendOfferRef = useRef(sendOffer);
  sendOfferRef.current = sendOffer;
  const handleSignalingMessageRef = useRef(handleSignalingMessage);
  handleSignalingMessageRef.current = handleSignalingMessage;
  const removePeerConnectionRef = useRef(removePeerConnection);
  removePeerConnectionRef.current = removePeerConnection;
  const resetConnectionsParentRef = useRef(resetConnections);
  resetConnectionsParentRef.current = resetConnections;
  const stopLocalStreamRef = useRef(stopLocalStream);
  stopLocalStreamRef.current = stopLocalStream;
  const currentUserIdRef = useRef(currentUserId);
  currentUserIdRef.current = currentUserId;

  // STOMP Subscriptions — only set up once when connected
  useEffect(() => {
    if (meetingState !== 'connected') return;

    const eventSub = stompService.subscribeMeetingEvents(meetingCode, (event) => {
      console.log('[Meeting] Received event:', event.type, event.username);
      
      switch (event.type) {
        case MeetingEventType.PARTICIPANT_JOINED: {
          const participant = event.data as MeetingParticipantResponse;
          setParticipants(prev => {
            const exists = prev.find(p => p.participantId === participant.participantId);
            return exists ? prev : [...prev, participant];
          });
          // Do not send offer to yourself
          if (currentUserIdRef.current && event.userId !== currentUserIdRef.current) {
            sendOfferRef.current(event.userId);
          }
          break;
        }
          
        case MeetingEventType.PARTICIPANT_LEFT:
          setParticipants(prev => prev.filter(p => p.user.id !== event.userId));
          removePeerConnectionRef.current(event.userId);
          break;

        case MeetingEventType.MEDIA_STATE_CHANGED:
        case MeetingEventType.SCREEN_SHARE_STARTED:
        case MeetingEventType.SCREEN_SHARE_STOPPED:
        case MeetingEventType.HAND_RAISED:
        case MeetingEventType.HAND_LOWERED: {
          const updatedParticipant = event.data as MeetingParticipantResponse;
          setParticipants(prev => prev.map(p => 
            p.participantId === updatedParticipant.participantId ? updatedParticipant : p
          ));
          break;
        }

        case MeetingEventType.MEETING_ENDED:
          setMeetingState('ended');
          resetConnectionsParentRef.current();
          stopLocalStreamRef.current();
          break;
      }
    });

    const chatSub = stompService.subscribeMeetingChat(meetingCode, (message) => {
      setChatMessages(prev => [...prev, message]);
    });

    const signalSub = stompService.subscribeSignals((signal) => {
      handleSignalingMessageRef.current(signal);
    });

    const errorSub = stompService.subscribeErrors((error) => {
      console.error('[Meeting] STOMP error:', error);
    });

    return () => {
      eventSub?.unsubscribe();
      chatSub?.unsubscribe();
      signalSub?.unsubscribe();
      errorSub?.unsubscribe();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingState, meetingCode]);

  // Broadcast local media state changes
  const lastMediaState = useRef({ isMicOn: false, isCamOn: false, isScreenSharing: false });
  
  useEffect(() => {
    if (meetingState !== 'connected') return;
    
    // Only send if changed
    if (
        lastMediaState.current.isMicOn !== isMicOn ||
        lastMediaState.current.isCamOn !== isCamOn ||
        lastMediaState.current.isScreenSharing !== isScreenSharing
    ) {
        stompService.sendMediaState(meetingCode, {
            audioEnabled: isMicOn,
            videoEnabled: isCamOn,
            screenSharing: isScreenSharing
        });
        
        lastMediaState.current = { isMicOn, isCamOn, isScreenSharing };
    }
  }, [isMicOn, isCamOn, isScreenSharing, meetingState, meetingCode]);

  // Actions
  const toggleHandRaiseLocal = useCallback(() => {
    if (meetingState === 'connected') {
      stompService.sendHandRaise(meetingCode);
    }
  }, [meetingCode, meetingState]);

  const sendChatMessage = useCallback((message: string) => {
    if (meetingState === 'connected') {
      stompService.sendChat(meetingCode, { message });
    }
  }, [meetingCode, meetingState]);

  const leaveMeeting = useCallback(() => {
    if (meetingState === 'connected') {
      stompService.sendLeave(meetingCode);
    }
    stompService.disconnect();
    resetConnections();
    stopLocalStream();
  }, [meetingCode, meetingState, resetConnections, stopLocalStream]);

  const endMeeting = useCallback(async () => {
    try {
      await meetingService.endMeeting(meetingCode);
      // The backend updates the DB and MAY broadcast MEETING_ENDED via STOMP.
      // As a reliable fallback, we also handle it locally immediately so the
      // host's UI always transitions even if the STOMP event is not received.
      setMeetingState('ended');
      resetConnections();
      stopLocalStream();
    } catch (err) {
      console.error('Failed to end meeting:', err);
    }
  }, [meetingCode, resetConnections, stopLocalStream]);

  // Cleanup ONLY on actual unmount — empty dep array prevents this firing on every state
  // change, which was causing the WebSocket to be killed right after it opened.
  const resetConnectionsRef = useRef(resetConnections);
  resetConnectionsRef.current = resetConnections;

  useEffect(() => {
    return () => {
      if (meetingStateRef.current === 'connected') {
        stompService.sendLeave(meetingCodeRef.current);
      }
      stompService.disconnect();
      resetConnectionsRef.current();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // intentionally empty — runs only on unmount

  return {
    meetingState,
    errorMsg,
    meetingDetail,
    participants,
    chatMessages,
    remoteStreams,
    currentUserId,
    toggleHandRaiseLocal,
    sendChatMessage,
    leaveMeeting,
    endMeeting
  };
}
