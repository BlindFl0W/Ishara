package com.ss.isharaback.controller;

import com.ss.isharaback.config.WebSocketAuthInterceptor;
import com.ss.isharaback.dto.meeting.signal.*;
import com.ss.isharaback.dto.participant.MeetingParticipantResponse;
import com.ss.isharaback.exception.ResourceNotFoundException;
import com.ss.isharaback.mapper.MeetingMapper;
import com.ss.isharaback.model.MeetingChat;
import com.ss.isharaback.model.MeetingParticipant;
import com.ss.isharaback.model.enums.MeetingEventType;
import com.ss.isharaback.repository.UserRepository;
import com.ss.isharaback.service.MeetingService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.messaging.Message;
import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Controller;

import java.security.Principal;
import java.time.OffsetDateTime;
import java.util.Map;

/**
 * WebSocket/STOMP controller for real-time meeting signaling.
 *
 * <p>Subscription map:
 * <ul>
 *   <li>{@code /topic/meeting/{code}/events} — broadcast events (join, leave, media state, etc.)</li>
 *   <li>{@code /topic/meeting/{code}/chat}   — broadcast chat messages</li>
 *   <li>{@code /user/queue/meeting/signal}   — private WebRTC signals to a specific user</li>
 *   <li>{@code /user/queue/errors}           — error responses to a specific user</li>
 * </ul>
 */
@Controller
@RequiredArgsConstructor
@Slf4j
public class MeetingSignalingController {

    private final MeetingService meetingService;
    private final MeetingMapper meetingMapper;
    private final SimpMessagingTemplate messagingTemplate;
    private final UserRepository userRepository;

    // ── Join ──────────────────────────────────────────────────────────────────

    /**
     * Handles a participant joining. Persists the participant record, links the
     * WebSocket session, then broadcasts PARTICIPANT_JOINED to all in the meeting.
     *
     * <p>After joining, the client receives:<br>
     * — a PARTICIPANT_JOINED event on {@code /topic/meeting/{code}/events}<br>
     * — (they should also fetch GET /api/meetings/{code} to hydrate full state)
     */
    @MessageMapping("/meeting/{code}/join")
    public void joinMeeting(
            @DestinationVariable String code,
            Principal principal,
            Message<?> message) {
        try {
            Long userId = resolveUserId(principal, message);
            String sessionId = resolveSessionId(message);

            MeetingParticipant participant = meetingService.joinMeeting(code, userId);

            // Link this WebSocket session to the participant for disconnect handling
            meetingService.setParticipantSessionId(participant.getId(), sessionId);

            MeetingParticipantResponse participantResponse = meetingMapper.toParticipantResponse(participant);

            broadcast(code, MeetingEventType.PARTICIPANT_JOINED,
                    userId, participant.getUser().getUsername(), participantResponse);

            log.info("[WS] {} joined meeting {}", principal.getName(), code);
        } catch (Exception e) {
            sendError(principal, e.getMessage());
            log.warn("[WS] Join failed for {} in meeting {}: {}", principal.getName(), code, e.getMessage());
        }
    }

    // ── Leave ─────────────────────────────────────────────────────────────────

    /**
     * Handles a participant voluntarily leaving.
     * Broadcasts PARTICIPANT_LEFT to remaining participants.
     */
    @MessageMapping("/meeting/{code}/leave")
    public void leaveMeeting(
            @DestinationVariable String code,
            Principal principal,
            Message<?> message) {
        try {
            Long userId = resolveUserId(principal, message);
            String username = principal.getName();

            meetingService.leaveMeeting(code, userId);

            broadcast(code, MeetingEventType.PARTICIPANT_LEFT, userId, username, null);
            log.info("[WS] {} left meeting {}", username, code);
        } catch (Exception e) {
            sendError(principal, e.getMessage());
        }
    }

    // ── WebRTC Signaling ──────────────────────────────────────────────────────

    /**
     * Relay a WebRTC signal (SDP offer/answer, ICE candidate) to the target peer.
     * The backend does NOT interpret the payload — it simply stamps the sender ID
     * and forwards it.
     */
    @MessageMapping("/meeting/{code}/signal")
    public void relaySignal(
            @DestinationVariable String code,
            @Payload SignalMessage signal,
            Principal principal,
            Message<?> message) {
        try {
            Long senderId = resolveUserId(principal, message);

            // Stamp sender so receiver knows who this is from
            signal.setSenderUserId(senderId);

            // Route to the specific target user's private queue
            messagingTemplate.convertAndSendToUser(
                    resolveUsernameById(signal.getTargetUserId()),
                    "/queue/meeting/signal",
                    signal);

            log.debug("[WS] Signal {} relayed from {} to user {} in meeting {}",
                    signal.getType(), principal.getName(), signal.getTargetUserId(), code);
        } catch (Exception e) {
            sendError(principal, e.getMessage());
        }
    }

    // ── Chat ──────────────────────────────────────────────────────────────────

    /**
     * Persist and broadcast a chat message.
     * Validates chat is enabled in meeting settings.
     */
    @MessageMapping("/meeting/{code}/chat")
    public void sendChat(
            @DestinationVariable String code,
            @Payload ChatMessageRequest request,
            Principal principal,
            Message<?> message) {
        try {
            Long userId = resolveUserId(principal, message);

            MeetingChat saved = meetingService.saveChatMessage(code, userId, request.getMessage());
            ChatMessageResponse response = meetingMapper.toChatMessageResponse(saved);

            messagingTemplate.convertAndSend("/topic/meeting/" + code + "/chat", response);

            log.debug("[WS] Chat from {} in meeting {}", principal.getName(), code);
        } catch (Exception e) {
            sendError(principal, e.getMessage());
        }
    }

    // ── Media State ───────────────────────────────────────────────────────────

    /**
     * Update and broadcast a participant's mic/camera/screen state.
     * Only changed fields (non-null) are applied.
     */
    @MessageMapping("/meeting/{code}/media-state")
    public void updateMediaState(
            @DestinationVariable String code,
            @Payload MediaStateMessage state,
            Principal principal,
            Message<?> message) {
        try {
            Long userId = resolveUserId(principal, message);
            MeetingParticipant participant = meetingService.updateMediaState(code, userId, state);

            // Determine event type for screen share transitions
            MeetingEventType eventType = resolveMediaEventType(state);

            broadcast(code, eventType, userId, principal.getName(),
                    meetingMapper.toParticipantResponse(participant));
        } catch (Exception e) {
            sendError(principal, e.getMessage());
        }
    }

    // ── Hand Raise ────────────────────────────────────────────────────────────

    /**
     * Toggle the hand-raise state for a participant and broadcast the change.
     */
    @MessageMapping("/meeting/{code}/hand-raise")
    public void toggleHandRaise(
            @DestinationVariable String code,
            Principal principal,
            Message<?> message) {
        try {
            Long userId = resolveUserId(principal, message);
            MeetingParticipant participant = meetingService.toggleHandRaise(code, userId);

            MeetingEventType eventType = participant.isHandRaised()
                    ? MeetingEventType.HAND_RAISED
                    : MeetingEventType.HAND_LOWERED;

            broadcast(code, eventType, userId, principal.getName(),
                    meetingMapper.toParticipantResponse(participant));
        } catch (Exception e) {
            sendError(principal, e.getMessage());
        }
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    /**
     * Broadcast a meeting event to all subscribers of /topic/meeting/{code}/events.
     */
    private void broadcast(String code, MeetingEventType type, Long userId, String username, Object data) {
        MeetingEventMessage event = MeetingEventMessage.builder()
                .type(type)
                .userId(userId)
                .username(username)
                .data(data)
                .timestamp(OffsetDateTime.now())
                .build();
        messagingTemplate.convertAndSend("/topic/meeting/" + code + "/events", event);
    }

    /**
     * Send an error message to a specific user's private queue.
     */
    private void sendError(Principal principal, String message) {
        messagingTemplate.convertAndSendToUser(
                principal.getName(),
                "/queue/errors",
                ApiErrorMessage.of(message));
    }

    /**
     * Resolve user ID from STOMP session attributes (cached at CONNECT time by
     * {@link WebSocketAuthInterceptor}). Falls back to a DB lookup if the attribute
     * is absent for any reason.
     */
    private Long resolveUserId(Principal principal, Message<?> message) {
        SimpMessageHeaderAccessor accessor = SimpMessageHeaderAccessor.wrap(message);
        Map<String, Object> attrs = accessor.getSessionAttributes();
        if (attrs != null && attrs.containsKey(WebSocketAuthInterceptor.SESSION_USER_ID)) {
            return (Long) attrs.get(WebSocketAuthInterceptor.SESSION_USER_ID);
        }
        // Fallback: DB lookup (should not normally be reached)
        return userRepository.findByEmail(principal.getName())
                .orElseThrow(() -> new ResourceNotFoundException("User not found: " + principal.getName()))
                .getId();
    }

    /**
     * Resolve the email for a given user ID — needed to route private signals
     * via convertAndSendToUser.
     */
    private String resolveUsernameById(Long userId) {
        return userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Target user not found: " + userId))
                .getEmail();
    }

    /**
     * Extract the STOMP session ID from message headers for disconnect mapping.
     */
    private String resolveSessionId(Message<?> message) {
        return (String) message.getHeaders()
                .getOrDefault("simpSessionId", "unknown-" + System.currentTimeMillis());
    }

    /**
     * Determine the appropriate event type for a media state change.
     */
    private MeetingEventType resolveMediaEventType(MediaStateMessage state) {
        if (Boolean.TRUE.equals(state.getScreenSharing())) return MeetingEventType.SCREEN_SHARE_STARTED;
        if (Boolean.FALSE.equals(state.getScreenSharing())) return MeetingEventType.SCREEN_SHARE_STOPPED;
        return MeetingEventType.MEDIA_STATE_CHANGED;
    }

    /**
     * Simple error payload for /user/queue/errors.
     */
    record ApiErrorMessage(String error, String timestamp) {
        static ApiErrorMessage of(String message) {
            return new ApiErrorMessage(message, OffsetDateTime.now().toString());
        }
    }
}
