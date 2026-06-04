package com.ss.isharaback.config;

import lombok.extern.slf4j.Slf4j;
import org.springframework.context.event.EventListener;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;

/**
 * Listens for WebSocket/STOMP session disconnect events.
 *
 * <p>After the LiveKit migration, participant presence (join/leave) is managed
 * by LiveKit webhooks — not by STOMP session events. STOMP is retained only
 * for chat messaging and the MEETING_ENDED broadcast.
 *
 * <p>This listener now only logs disconnects for debugging purposes.
 * It does NOT modify participant state (that's handled by
 * {@link com.ss.isharaback.controller.LiveKitWebhookController}).
 */
@Component
@Slf4j
public class WebSocketEventListener {

    @EventListener
    public void handleSessionDisconnect(SessionDisconnectEvent event) {
        StompHeaderAccessor accessor = StompHeaderAccessor.wrap(event.getMessage());
        String sessionId = accessor.getSessionId();
        log.debug("[WS] STOMP session disconnected: {}", sessionId);
    }
}
