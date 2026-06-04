package com.ss.isharaback.dto.livekit;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Response DTO for the LiveKit token endpoint.
 * Contains everything the frontend needs to connect to a LiveKit room.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class LiveKitTokenResponse {

    /**
     * Signed JWT token that the frontend passes to livekit-client's Room.connect().
     */
    private String token;

    /**
     * The WebSocket URL the frontend should connect to (e.g., "ws://localhost:7880").
     */
    private String url;
}
