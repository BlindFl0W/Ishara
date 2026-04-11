package com.ss.isharaback.config;

import com.ss.isharaback.security.JwtTokenProvider;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

/**
 * STOMP channel interceptor that enforces JWT authentication on WebSocket connections.
 *
 * <p>The token can be supplied in two ways (matching how browsers send it):
 * <ol>
 *   <li>As a STOMP native header: {@code Authorization: Bearer <token>}</li>
 *   <li>As a query param on the SockJS handshake URL: {@code /ws?token=<token>}</li>
 * </ol>
 *
 * <p>On a valid CONNECT frame the resolved {@link UsernamePasswordAuthenticationToken}
 * is set as the STOMP session's {@code Principal}. This makes {@code Principal} available
 * in all subsequent {@code @MessageMapping} methods.
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class WebSocketAuthInterceptor implements ChannelInterceptor {

    private final JwtTokenProvider jwtTokenProvider;
    private final UserDetailsService userDetailsService;

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        StompHeaderAccessor accessor =
                MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);

        if (accessor != null && StompCommand.CONNECT.equals(accessor.getCommand())) {
            String token = extractToken(accessor);

            if (!StringUtils.hasText(token)) {
                log.warn("[WS] CONNECT attempt with missing JWT token");
                throw new org.springframework.messaging.MessageDeliveryException(
                        "Missing authentication token");
            }

            if (!jwtTokenProvider.validateToken(token)) {
                log.warn("[WS] CONNECT attempt with invalid JWT token");
                throw new org.springframework.messaging.MessageDeliveryException(
                        "Invalid or expired authentication token");
            }

            String username = jwtTokenProvider.extractUsername(token);
            UserDetails userDetails = userDetailsService.loadUserByUsername(username);

            UsernamePasswordAuthenticationToken authentication =
                    new UsernamePasswordAuthenticationToken(
                            userDetails, null, userDetails.getAuthorities());

            // Set the authenticated principal on the STOMP session
            accessor.setUser(authentication);

            log.debug("[WS] Authenticated WebSocket connection for user: {}", username);
        }

        return message;
    }

    /**
     * Extract JWT from STOMP Authorization header or from a native header named "token".
     * SockJS clients typically pass the token as a query parameter which gets forwarded
     * as a native STOMP header during the CONNECT frame by the client library.
     */
    private String extractToken(StompHeaderAccessor accessor) {
        // 1. Try "Authorization: Bearer <token>" native header
        String bearerToken = accessor.getFirstNativeHeader("Authorization");
        if (StringUtils.hasText(bearerToken) && bearerToken.startsWith("Bearer ")) {
            return bearerToken.substring(7);
        }

        // 2. Try raw "token" native header (common with SockJS + query param approach)
        String rawToken = accessor.getFirstNativeHeader("token");
        if (StringUtils.hasText(rawToken)) {
            return rawToken;
        }

        return null;
    }
}
