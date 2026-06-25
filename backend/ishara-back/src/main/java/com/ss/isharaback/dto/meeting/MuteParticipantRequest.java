package com.ss.isharaback.dto.meeting;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

/**
 * Request DTO for server-side muting of a participant's track.
 * Used by the host via POST /api/meetings/{code}/participants/{userId}/mute
 */
@Data
public class MuteParticipantRequest {

    /**
     * The LiveKit track SID to mute or unmute.
     * Obtainable from the participant's track list on the frontend
     * (e.g., participant.audioTrackPublications.values().next().trackSid).
     */
    @NotBlank
    private String trackSid;

    /** true to mute the track, false to unmute. */
    @NotNull
    private Boolean muted;
}
