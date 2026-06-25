package com.ss.isharaback.dto.meeting;

import com.ss.isharaback.model.enums.KnockStatus;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * Response DTO for the knock endpoint ({@code POST /api/meetings/{code}/knock}).
 * <p>
 * Also used as the {@code data} payload pushed over the WebSocket inside a
 * {@code PARTICIPANT_ADMITTED} event when the host admits a waiting participant,
 * so the joiner receives the token without a second HTTP request.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class KnockMeetingResponse {

    /**
     * Signed JWT token the frontend passes to LiveKitRoom.connect().
     * Null unless status = "JOINED" (token not issued for waiting/blocked states).
     */
    private String token;

    /** The WebSocket URL the frontend should connect to. */
    private String url;

    /**
     * "JOINED"           — token is valid, frontend can connect to LiveKit immediately.
     * "WAITING"          — waiting room is enabled; user is pending host admission.
     * "WAITING_FOR_HOST" — meeting is READY but the host has not connected yet.
     * "ENDED"            — meeting has ended or been canceled.
     * "BLOCKED"          — user is temporarily blocked after repeated denials (see retryAfterSeconds).
     */
    private KnockStatus status;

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

    /** Saved spoken language preference for meeting UI bootstrap */
    private String spokenLanguageCode;

    /**
     * When status = "BLOCKED", the number of seconds the user must wait before
     * knocking again. Null for all other statuses.
     */
    private Integer retryAfterSeconds;
}
