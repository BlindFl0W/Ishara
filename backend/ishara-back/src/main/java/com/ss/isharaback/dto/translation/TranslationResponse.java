package com.ss.isharaback.dto.translation;

import com.ss.isharaback.model.enums.TranslationStatus;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.OffsetDateTime;
import java.util.List;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class TranslationResponse {
    private Long translationId;
    private TranslationStatus status;
    private String translatedText;
    private String sourceText;
    private List<String> glosses;
    private String sourceLanguageName;
    private String sourceLanguageCode;
    private String targetLanguageName;
    private String targetLanguageCode;
    private String videoTitle;
    private OffsetDateTime createdAt;
    private String errorMessage;
    private Long processingTimeMs;
    /** Current worker stage while PROCESSING (EXTRACTING / RECOGNIZING / TRANSLATING); null otherwise. */
    private String stage;
}