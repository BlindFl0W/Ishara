package com.ss.isharaback.config;

import io.livekit.server.AgentDispatchServiceClient;
import io.livekit.server.RoomServiceClient;
import io.livekit.server.WebhookReceiver;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Configuration for LiveKit SFU integration.
 * Initializes the RoomServiceClient (for managing rooms) and
 * WebhookReceiver (for validating incoming webhook requests).
 */
@Configuration
public class LiveKitConfig {

    @Value("${livekit.host}")
    private String livekitHost;

    @Value("${livekit.api-key}")
    private String apiKey;

    @Value("${livekit.api-secret}")
    private String apiSecret;

    /**
     * RoomServiceClient allows the backend to manage LiveKit rooms
     * programmatically (e.g., delete a room when a meeting ends).
     */
    @Bean
    public RoomServiceClient roomServiceClient() {
        return RoomServiceClient.createClient(livekitHost, apiKey, apiSecret);
    }

    /**
     * AgentDispatchServiceClient dispatches named agents to specific rooms.
     * Used when a room starts to send both caption-agent and sign-agent into it.
     */
    @Bean
    public AgentDispatchServiceClient agentDispatchServiceClient() {
        return AgentDispatchServiceClient.createClient(livekitHost, apiKey, apiSecret);
    }

    /**
     * WebhookReceiver validates the JWT signature on incoming webhook
     * requests from the LiveKit server, ensuring they are authentic.
     */
    @Bean
    public WebhookReceiver webhookReceiver() {
        return new WebhookReceiver(apiKey, apiSecret);
    }
}
