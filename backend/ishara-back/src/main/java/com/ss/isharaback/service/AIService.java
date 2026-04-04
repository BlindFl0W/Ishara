package com.ss.isharaback.service;

import com.ss.isharaback.dto.translation.AITranslationResult;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;

@Service
@Slf4j
public class AIService {
    public AITranslationResult translate(MultipartFile video, String sourceLanguageCode, String targetLanguageCode) {
        log.info("MockAIService: simulating translation for file='{}', {}->{}",
                video.getOriginalFilename(), sourceLanguageCode, targetLanguageCode);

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
    }
}
