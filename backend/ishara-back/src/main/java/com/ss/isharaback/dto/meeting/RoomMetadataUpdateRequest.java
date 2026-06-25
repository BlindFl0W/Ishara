package com.ss.isharaback.dto.meeting;

import jakarta.validation.constraints.NotBlank;
import lombok.Data;

@Data
public class RoomMetadataUpdateRequest {
    @NotBlank
    private String metadata;
}
