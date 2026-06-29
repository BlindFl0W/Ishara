package com.ss.isharaback.dto.translation;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class TranslationCallback {
    private String status; // "COMPLETED" or "FAILED"
    private String translatedText;
    private String sourceText;
    private List<String> glosses;
    private Long processingTimeMs;
    private Long extractionTimeMs;
    private Long recognitionTimeMs;
    private Long translationTimeMs;
    private String errorMessage;
    /** Stable id for this logical delivery; reused across the worker's HTTP retries for dedupe. */
    private String deliveryId;
    /** Trace ID for correlating logs across backend and worker. */
    private String traceId;
}
