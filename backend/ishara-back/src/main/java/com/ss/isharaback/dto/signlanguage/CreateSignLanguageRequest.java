package com.ss.isharaback.dto.signlanguage;

import jakarta.validation.constraints.NotBlank;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CreateSignLanguageRequest {

    @NotBlank(message = "Sign language code is required")
    private String signLanguageCode;

    @NotBlank(message = "Target language code is required")
    private String targetLanguageCode;
}