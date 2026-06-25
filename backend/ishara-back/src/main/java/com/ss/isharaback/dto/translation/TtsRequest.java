package com.ss.isharaback.dto.translation;

import jakarta.validation.constraints.NotBlank;
import lombok.Data;

@Data
public class TtsRequest {
    @NotBlank
    private String text;

    @NotBlank
    private String languageCode;
}
