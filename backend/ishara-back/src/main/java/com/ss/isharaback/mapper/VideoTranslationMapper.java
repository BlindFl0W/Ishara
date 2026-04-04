package com.ss.isharaback.mapper;

import com.ss.isharaback.dto.translation.TranslationResponse;
import com.ss.isharaback.model.VideoTranslation;
import org.springframework.stereotype.Component;

@Component
public class VideoTranslationMapper {

    public TranslationResponse toResponse(VideoTranslation t) {
        return TranslationResponse.builder()
                .translationId(t.getId())
                .status(t.getStatus())
                .translatedText(t.getTranslatedText())
                .glosses(t.getGlosses())
                .createdAt(t.getCreatedAt())
                .errorMessage(t.getErrorMessage())
                .build();
    }
}