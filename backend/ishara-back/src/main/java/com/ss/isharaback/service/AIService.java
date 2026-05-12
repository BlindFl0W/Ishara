package com.ss.isharaback.service;

import com.ss.isharaback.dto.translation.AITranslationResult;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.List;

@Service
@Slf4j
public class AIService {

    /**
     * Translates a sign language video to text.
     * Accepts a MinIO object key (or pre-signed URL) to locate the video.
     *
     * @param videoObjectKey the MinIO object key for the video
     * @param sourceLanguageCode source sign language code
     * @param targetLanguageCode target spoken language code
     * @return the translation result
     */
    public AITranslationResult translate(String videoObjectKey, String sourceLanguageCode, String targetLanguageCode) {
        log.info("MockAIService: simulating translation for video='{}', {}->{}",
                videoObjectKey, sourceLanguageCode, targetLanguageCode);

        simulateProcessingDelay();

        return AITranslationResult.builder()
                .translatedText("Hello, how are you?")
                .glosses(List.of("HELLO", "HOW", "YOU"))
                .processingTimeMs(2000)
                .build();
    }

    private void simulateProcessingDelay() {
        try {
            Thread.sleep(2000);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
//        throw new RuntimeException("Simulated AI processing error");
    }
}
