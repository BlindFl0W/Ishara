package com.ss.isharaback.dto.meeting;

import com.ss.isharaback.model.enums.MeetingAccessType;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

/**
 * Request DTO to switch a meeting's waiting-room access policy. Used by the host via
 * {@code PUT /api/meetings/{code}/access-type}. Switching to {@code OPEN} admits everyone
 * currently waiting.
 */
@Data
public class AccessTypeUpdateRequest {

    /** {@code OPEN} or {@code ADMIT_FIRST}. */
    @NotNull
    private MeetingAccessType accessType;
}
