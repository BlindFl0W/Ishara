package com.ss.isharaback.dto.meeting;

import jakarta.validation.constraints.NotNull;
import lombok.Data;

/**
 * Request DTO to admit or deny a participant from the waiting room.
 * Used by the host via POST /api/meetings/{code}/participants/{userId}/admit
 */
@Data
public class AdmitParticipantRequest {

    /** The ID of the user to admit or deny. */
    @NotNull
    private Long userId;

    /** true = admit the participant, false = deny them. */
    @NotNull
    private Boolean admit;
}
