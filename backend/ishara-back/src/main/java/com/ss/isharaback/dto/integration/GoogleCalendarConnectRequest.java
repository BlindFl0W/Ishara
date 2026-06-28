package com.ss.isharaback.dto.integration;

import jakarta.validation.constraints.NotBlank;
import lombok.Data;

@Data
public class GoogleCalendarConnectRequest {
    @NotBlank(message = "Authorization code is required")
    private String code;
}
