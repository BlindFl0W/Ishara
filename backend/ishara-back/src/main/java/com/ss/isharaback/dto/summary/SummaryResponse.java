package com.ss.isharaback.dto.summary;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.OffsetDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SummaryResponse {
    private Long id;
    private Long meetingId;
    private String summaryText;
    private String summaryFilePath;
    private String aiModelUsed;
    private OffsetDateTime generatedAt;
}