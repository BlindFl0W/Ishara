package com.ss.isharaback.dto.summary;

import jakarta.validation.constraints.NotBlank;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CreateSummaryRequest {

    @NotBlank(message = "Summary text is required")
    private String summaryText;

    private String summaryFilePath;
    private String aiModelUsed;
}