package com.ss.isharaback.dto.meeting;

import jakarta.validation.constraints.NotNull;
import lombok.Data;

/**
 * Request DTO to resolve a knock — admit or deny a participant from the waiting room.
 * Used by the host via {@code POST /api/meetings/{code}/participants/{userId}/resolve-knock}.
 * The target user is taken from the path; the body carries only the decision.
 */
@Data
public class ResolveKnockRequest {

    /** true = admit the participant, false = deny them. */
    @NotNull
    private Boolean admit;
}
