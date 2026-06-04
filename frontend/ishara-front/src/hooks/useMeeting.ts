import { useState, useEffect, useRef } from 'react';
import { ConnectionState } from 'livekit-client';
import { useLiveKitRoom } from './useLiveKitRoom';
import type { ReactionPayload } from './useLiveKitRoom';
import { meetingService } from '../services/meeting.service';
import { livekitService } from '../services/livekit.service';
import { stompService } from '../services/stomp.service';
import { authService } from '../services/auth.service';
import { MeetingEventType } from '../types/meeting.types';
import type { MeetingDetailResponse, MeetingParticipantResponse } from '../types/meeting.types';
import type { ChatMessageResponse } from '../types/meeting.types';

export type MeetingState = 'initializing' | 'connecting' | 'connected' | 'error' | 'ended';

interface UseMeetingProps {
  meetingCode: string;
  initialMicOn?: boolean;
  initialCamOn?: boolean;
}

export function useMeeting({ meetingCode, initialMicOn, initialCamOn }: UseMeetingProps) {
  const [meetingState, setMeetingState] = useState<MeetingState>('initializing');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  
  const [meetingDetail, setMeetingDetail] = useState<MeetingDetailResponse | null>(null);
  const [participants, setParticipants] = useState<MeetingParticipantResponse[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessageResponse[]>([]);
  const [currentUserId, setCurrentUserId] = useState<number | null>(null);
  // Holds the most recent reaction received from a remote participant
  const [receivedReaction, setReceivedReaction] = useState<ReactionPayload | null>(null);

  // Display name used when broadcasting reactions
  const [displayName, setDisplayName] = useState('User');

  const [livekitUrl, setLivekitUrl] = useState('');
  const [livekitToken, setLivekitToken] = useState('');

  const meetingStateRef = useRef<MeetingState>('initializing');
  meetingStateRef.current = meetingState;

  // ─── LiveKit Room ────────────────────────────────────────────────────────
  const {
    room,
    connectionState,
    localParticipant,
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
    disconnect: disconnectLiveKit,
  } = useLiveKitRoom({
    url: livekitUrl,
    token: livekitToken,
    initialMicOn,
    initialCamOn,
    localDisplayName: displayName,
    onReactionReceived: (reaction) => {
      // Stamp a unique nonce so MeetingRoom can detect each new reaction even if
      // the same emoji is sent twice in a row.
      setReceivedReaction({ ...reaction, _nonce: Date.now() } as ReactionPayload & { _nonce: number });
    },
    onDisconnected: (reason) => {
      console.log('[Meeting] LiveKit disconnected, reason:', reason);
      if (meetingStateRef.current === 'connected') {
        setMeetingState('ended');
      }
    },
  });

  // Track LiveKit connection state → our meeting state
  useEffect(() => {
    if (connectionState === ConnectionState.Connected && meetingState === 'connecting') {
      setMeetingState('connected');
    }
  }, [connectionState, meetingState]);

  // ─── Step 1: Fetch initial data + LiveKit token ────────────────────────
  useEffect(() => {
    let active = true;

    const init = async () => {
      try {
        const user = await authService.getCurrentUser();
        if (active) {
          setCurrentUserId(user.id);
          setDisplayName(user.username || 'User');
        }

        // Step 1: Get token first — this registers us as a participant in the DB
        const tokenData = await livekitService.getToken(meetingCode);

        // Step 2: Now fetch meeting details (we're guaranteed to be in the participant list)
        const [detailData, chatData] = await Promise.all([
          meetingService.getMeetingDetail(meetingCode),
          meetingService.getChatHistory(meetingCode),
        ]);

        if (!active) return;

        setMeetingDetail(detailData);
        setParticipants(detailData.participants);
        setChatMessages(chatData);

        // 3. Set LiveKit connection details → triggers useLiveKitRoom connection
        setLivekitUrl(tokenData.url);
        setLivekitToken(tokenData.token);
        setMeetingState('connecting');

        // 4. Connect STOMP (for chat + meeting-ended only)
        const jwtToken = localStorage.getItem('accessToken');
        if (jwtToken) {
          stompService.connect(
            jwtToken,
            () => {
              console.log('[Meeting] STOMP connected for chat/events');
            },
            (err) => {
              console.warn('[Meeting] STOMP connection failed:', err);
            }
          );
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

  // ─── Step 2: STOMP Subscriptions (chat + meeting-ended only) ───────────
  useEffect(() => {
    if (meetingState !== 'connecting' && meetingState !== 'connected') return;

    const eventSub = stompService.subscribeMeetingEvents(meetingCode, (event) => {
      switch (event.type) {
        case MeetingEventType.MEETING_ENDED:
          setMeetingState('ended');
          disconnectLiveKit();
          break;

        case MeetingEventType.PARTICIPANT_JOINED:
          // A new participant joined — add them to the DB metadata list so
          // MeetingStage can show their display name without a refresh.
          if (event.data) {
            const joined = event.data as MeetingParticipantResponse;
            setParticipants(prev => {
              const exists = prev.some(p => p.participantId === joined.participantId);
              return exists ? prev : [...prev, joined];
            });
          }
          break;

        case MeetingEventType.PARTICIPANT_LEFT:
          // A participant left — remove them from the DB metadata list.
          setParticipants(prev =>
            prev.filter(p => p.user.id !== event.userId)
          );
          break;

        default:
          break;
      }
    });

    const chatSub = stompService.subscribeMeetingChat(meetingCode, (message) => {
      setChatMessages(prev => [...prev, message]);
    });

    return () => {
      eventSub?.unsubscribe();
      chatSub?.unsubscribe();
    };
  }, [meetingCode, meetingState, disconnectLiveKit]);

  // ─── Actions ─────────────────────────────────────────────────────────────
  
  const sendChatMessage = (message: string) => {
    stompService.sendChat(meetingCode, { message });
  };

  const leaveMeeting = async () => {
    try {
      disconnectLiveKit();
      stompService.disconnect();
      setMeetingState('ended');
    } catch (err) {
      console.error('Failed to leave meeting', err);
    }
  };

  const endMeeting = async () => {
    try {
      await meetingService.endMeeting(meetingCode);
      // The API call deletes the LiveKit room, which disconnects us.
      // But we can also proactively clean up:
      disconnectLiveKit();
      stompService.disconnect();
      setMeetingState('ended');
    } catch (err) {
      console.error('Failed to end meeting', err);
    }
  };

  return {
    meetingState,
    errorMsg,
    meetingDetail,
    participants,
    chatMessages,
    currentUserId,
    
    // LiveKit participants and tracks
    room,
    localParticipant,
    remoteParticipants,
    
    // Media Controls
    isMicEnabled,
    isCamEnabled,
    isScreenShareEnabled,
    toggleMic,
    toggleCam,
    toggleScreenShare,
    
    // Hand raise
    isHandRaised,
    toggleHandRaise,

    // Reactions
    sendReaction,
    receivedReaction,
    
    // Actions
    sendChatMessage,
    leaveMeeting,
    endMeeting
  };
}
