package com.ss.isharaback.config;

import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Configuration;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;

/**
 * Configures the STOMP over WebSocket message broker.
 *
 * <p>Topic layout:
 * <ul>
 *   <li>{@code /topic/meeting/{code}/events} — broadcast events to all in a meeting</li>
 *   <li>{@code /topic/meeting/{code}/chat}   — broadcast chat messages</li>
 *   <li>{@code /user/queue/meeting/signal}   — private WebRTC signaling to one peer</li>
 *   <li>{@code /user/queue/errors}           — per-user error messages</li>
 * </ul>
 */
@Configuration
@EnableWebSocketMessageBroker
@RequiredArgsConstructor
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

    private final WebSocketAuthInterceptor webSocketAuthInterceptor;

    @Override
    public void configureMessageBroker(MessageBrokerRegistry registry) {
        // In-memory broker for /topic (broadcast) and /queue (user-specific)
        registry.enableSimpleBroker("/topic", "/queue");

        // Messages sent to /app/... are routed to @MessageMapping methods
        registry.setApplicationDestinationPrefixes("/app");

        // Enables /user/{username}/queue/... addressing for private messages
        registry.setUserDestinationPrefix("/user");
    }

    @Override
    public void registerStompEndpoints(StompEndpointRegistry registry) {
        // Raw WebSocket endpoint — for native WebSocket clients (Postman, mobile, browser WebSocket API)
        registry.addEndpoint("/ws")
                .setAllowedOriginPatterns("*");

        // SockJS fallback endpoint — for older browsers or when WebSocket is blocked
        registry.addEndpoint("/ws-sockjs")
                .setAllowedOriginPatterns("*")
                .withSockJS();

        // Raw WebSocket endpoint for modern clients (@stomp/stompjs)
        registry.addEndpoint("/ws-raw")
                .setAllowedOriginPatterns("*");
    }

    @Override
    public void configureClientInboundChannel(ChannelRegistration registration) {
        // JWT authentication is applied to every incoming STOMP frame
        registration.interceptors(webSocketAuthInterceptor);
    }
}
