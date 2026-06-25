package com.ss.isharaback.mapper;

import com.ss.isharaback.dto.translation.TranslationResponse;
import com.ss.isharaback.model.VideoTranslation;
import org.springframework.stereotype.Component;

import java.nio.file.Paths;

@Component
public class VideoTranslationMapper {

    public TranslationResponse toResponse(VideoTranslation t) {
        return TranslationResponse.builder()
                .translationId(t.getId())
                .status(t.getStatus())
                .translatedText(t.getTranslatedText())
                .glosses(t.getGlosses())
                .sourceLanguageName(t.getSourceSignLanguage().getName())
                .sourceLanguageCode(t.getSourceSignLanguage().getCode())
                .sourceText(t.getSourceText())
                .targetLanguageName(t.getTargetOutputLanguage().getName())
                .targetLanguageCode(t.getTargetOutputLanguage().getCode())
                .videoTitle(t.getVideoTitle() != null ? t.getVideoTitle()
                        : t.getVideoPath() != null ? Paths.get(t.getVideoPath()).getFileName().toString()
                        : "Untitled Video")
                .createdAt(t.getCreatedAt())
                .errorMessage(t.getErrorMessage())
                .processingTimeMs(t.getProcessingTimeMs())
                .stage(t.getStage())
                .build();
    }
}