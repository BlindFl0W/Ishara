package com.ss.isharaback.controller;

import com.ss.isharaback.config.WebSocketAuthInterceptor;
import com.ss.isharaback.dto.meeting.signal.ChatMessageRequest;
import com.ss.isharaback.dto.meeting.signal.ChatMessageResponse;
import com.ss.isharaback.dto.meeting.signal.MeetingEventMessage;
import com.ss.isharaback.exception.ResourceNotFoundException;
import com.ss.isharaback.mapper.MeetingMapper;
import com.ss.isharaback.model.MeetingChat;
import com.ss.isharaback.model.enums.MeetingEventType;
import com.ss.isharaback.repository.UserRepository;
import com.ss.isharaback.service.MeetingService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.messaging.Message;
import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Controller;

import java.security.Principal;
import java.time.OffsetDateTime;
import java.util.Map;

/**
 * WebSocket/STOMP controller for real-time meeting messaging.
 *
 * <p>After the LiveKit migration, this controller handles ONLY:
 * <ul>
 *   <li><b>Chat</b> — persisted messages broadcast to {@code /topic/meeting/{code}/chat}</li>
 *   <li><b>Meeting lifecycle events</b> — e.g., MEETING_ENDED broadcast to {@code /topic/meeting/{code}/events}</li>
 * </ul>
 *
 * <p>All WebRTC signaling (SDP/ICE), media state, hand raise, and participant
 * join/leave are now handled by LiveKit (SFU + webhooks).
 */
@Controller
@RequiredArgsConstructor
@Slf4j
public class MeetingSignalingController {

    private final MeetingService meetingService;
    private final MeetingMapper meetingMapper;
    private final SimpMessagingTemplate messagingTemplate;
    private final UserRepository userRepository;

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

    // ── Helpers ───────────────────────────────────────────────────────────────

    /**
     * Broadcast a meeting event to all subscribers of /topic/meeting/{code}/events.
     * Used by MeetingService when the host ends a meeting to notify all connected clients.
     */
    public void broadcast(String code, MeetingEventType type, Long userId, String username, Object data) {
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
     * Simple error payload for /user/queue/errors.
     */
    record ApiErrorMessage(String error, String timestamp) {
        static ApiErrorMessage of(String message) {
            return new ApiErrorMessage(message, OffsetDateTime.now().toString());
        }
    }
}
