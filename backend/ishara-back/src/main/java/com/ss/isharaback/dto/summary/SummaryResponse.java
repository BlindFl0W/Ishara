package com.ss.isharaback.dto.summary;

import com.ss.isharaback.model.enums.SummaryLanguage;
import com.ss.isharaback.model.enums.SummaryStatus;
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
    private SummaryStatus status;
    private SummaryLanguage language;
    private String summaryText;
    private String aiModelUsed;
    private String errorMessage;
    private OffsetDateTime generatedAt;
}
