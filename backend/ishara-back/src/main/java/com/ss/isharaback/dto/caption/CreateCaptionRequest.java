package com.ss.isharaback.dto.caption;

import com.ss.isharaback.dto.CaptionSegment;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CreateCaptionRequest {

    @NotBlank(message = "Language code is required")
    private String languageCode;

    @NotEmpty(message = "Caption data cannot be empty")
    private List<CaptionSegment> captionData;

    private Long userId;
}
