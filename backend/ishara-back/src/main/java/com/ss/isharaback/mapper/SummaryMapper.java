package com.ss.isharaback.mapper;

import com.ss.isharaback.dto.summary.SummaryResponse;
import com.ss.isharaback.model.Summary;
import org.springframework.stereotype.Component;

@Component
public class SummaryMapper {

    public SummaryResponse toResponse(Summary s) {
        return SummaryResponse.builder()
                .id(s.getId())
                .meetingId(s.getMeeting().getId())
                .status(s.getStatus())
                .language(s.getLanguage())
                .summaryText(s.getSummaryText())
                .aiModelUsed(s.getAiModelUsed())
                .errorMessage(s.getErrorMessage())
                .generatedAt(s.getGeneratedAt())
                .build();
    }
}
