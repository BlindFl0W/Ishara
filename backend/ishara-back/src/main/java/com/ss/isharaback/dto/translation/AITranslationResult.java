package com.ss.isharaback.dto.translation;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

// What the AI service returns internally
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class AITranslationResult {
    private String translatedText;
    private List<String> glosses;
    private long processingTimeMs;
}