package com.ss.isharaback.dto.livekit;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * Response DTO for the LiveKit token endpoint.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class LiveKitTokenResponse {

    /**
     * Signed JWT token the frontend passes to LiveKitRoom.connect().
     * Null when status = "WAITING" (token not issued yet).
     */
    private String token;

    /** The WebSocket URL the frontend should connect to. */
    private String url;

    /**
     * "JOINED"  — token is valid, frontend can connect to LiveKit immediately.
     * "WAITING" — waiting room is enabled; user is pending host admission.
     * "DENIED"  — host has denied this user entry.
     */
    private String status;

    /**
     * True if the authenticated user is the meeting host.
     * Frontend uses this to decide which controls to show (mute others, spotlight, etc.).
     */
    @JsonProperty("isHost")
    private boolean isHost;

    /** Saved sign language preference for meeting UI bootstrap. */
    private String signLanguageCode;

    /** Saved caption language preference for meeting UI bootstrap and caption defaults. */
    private String captionLanguageCode;
}
