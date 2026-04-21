package com.ss.isharaback.service;

import com.ss.isharaback.config.RabbitMQConfig;
import com.ss.isharaback.dto.translation.AITranslationResult;
import com.ss.isharaback.dto.translation.TranslationMessage;
import com.ss.isharaback.model.VideoTranslation;
import com.ss.isharaback.model.enums.TranslationStatus;
import com.ss.isharaback.repository.VideoTranslationRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Slf4j
public class TranslationConsumer {

    private final VideoTranslationRepository translationRepository;
    private final AIService aiService;

    /**
     * Listens on the translation queue and processes video translation jobs.
     * Downloads the video from MinIO (via the object key), calls the AI service,
     * and updates the database with the result.
     */
    @RabbitListener(queues = RabbitMQConfig.QUEUE)
    @Transactional
    public void processTranslation(TranslationMessage message) {
        log.info("Received translation job: translationId={}", message.getTranslationId());

        VideoTranslation translation = translationRepository.findById(message.getTranslationId())
                .orElse(null);

        if (translation == null) {
            log.warn("Translation not found: id={}, skipping", message.getTranslationId());
            return;
        }

        try {
            AITranslationResult result = aiService.translate(
                    message.getVideoObjectKey(),
                    message.getSourceLanguageCode(),
                    message.getTargetLanguageCode()
            );

            translation.setTranslatedText(result.getTranslatedText());
            translation.setGlosses(result.getGlosses());
            translation.setStatus(TranslationStatus.COMPLETED);

            log.info("Translation completed: id={}", message.getTranslationId());
        } catch (Exception e) {
            translation.setStatus(TranslationStatus.FAILED);
            translation.setErrorMessage(e.getMessage());
            log.error("Translation failed: id={}, error={}", message.getTranslationId(), e.getMessage());
        }

        translationRepository.save(translation);
    }
}
