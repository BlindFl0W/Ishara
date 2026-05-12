package com.ss.isharaback.config;

import com.ss.isharaback.dto.meeting.signal.MeetingEventMessage;
import com.ss.isharaback.mapper.MeetingMapper;
import com.ss.isharaback.model.MeetingParticipant;
import com.ss.isharaback.model.enums.MeetingEventType;
import com.ss.isharaback.service.MeetingService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.event.EventListener;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;

import java.time.OffsetDateTime;

/**
 * Listens for WebSocket session disconnect events and cleans up participant state.
 *
 * <p>When a browser tab is closed, the network drops, or the user navigates away,
 * the WebSocket session closes. This listener:
 * <ol>
 *   <li>Looks up the participant by the STOMP session ID stored at join time</li>
 *   <li>Sets their {@code leftAt} timestamp (auto-leave)</li>
 *   <li>Broadcasts a {@code PARTICIPANT_LEFT} event so other clients update their UI</li>
 * </ol>
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class WebSocketEventListener {

    private final MeetingService meetingService;
    private final MeetingMapper meetingMapper;
    private final SimpMessagingTemplate messagingTemplate;

    @EventListener
    public void handleSessionDisconnect(SessionDisconnectEvent event) {
        StompHeaderAccessor accessor = StompHeaderAccessor.wrap(event.getMessage());
        String sessionId = accessor.getSessionId();

        if (sessionId == null) return;

        log.debug("[WS] Session disconnect: {}", sessionId);

        MeetingParticipant participant = meetingService.handleDisconnect(sessionId);

        if (participant == null) {
            // No active meeting session for this WebSocket connection — nothing to do
            return;
        }

        String meetingCode = participant.getMeeting().getMeetingCode();
        Long userId = participant.getUser().getId();
        String username = participant.getUser().getUsername();

        // Broadcast PARTICIPANT_LEFT to remaining participants
        MeetingEventMessage event2 = MeetingEventMessage.builder()
                .type(MeetingEventType.PARTICIPANT_LEFT)
                .userId(userId)
                .username(username)
                .data(meetingMapper.toParticipantResponse(participant))
                .timestamp(OffsetDateTime.now())
                .build();

        messagingTemplate.convertAndSend("/topic/meeting/" + meetingCode + "/events", event2);

        log.info("[WS] Auto-left {} from meeting {} on disconnect (session: {})",
                username, meetingCode, sessionId);
    }
}
