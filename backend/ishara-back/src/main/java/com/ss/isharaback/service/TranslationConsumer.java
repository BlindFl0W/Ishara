package com.ss.isharaback.service;

import com.ss.isharaback.config.RabbitMQConfig;
import com.ss.isharaback.dto.translation.AITranslationResult;
import com.ss.isharaback.dto.translation.TranslationMessage;
import com.ss.isharaback.dto.translation.TranslationResponse;
import com.ss.isharaback.mapper.VideoTranslationMapper;
import com.ss.isharaback.model.VideoTranslation;
import com.ss.isharaback.model.enums.TranslationStatus;
import com.ss.isharaback.repository.VideoTranslationRepository;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Slf4j
public class TranslationConsumer {

    private final VideoTranslationRepository translationRepository;
    private final AIService aiService;
    private final SimpMessagingTemplate messagingTemplate;
    private final VideoTranslationMapper mapper;

    /**
     * Listens on the translation queue and processes video translation jobs.
     * Downloads the video from MinIO (via the object key), calls the AI service,
     * and updates the database with the result.
     * Sends a real-time notification to the user when processing finishes.
     */
    @RabbitListener(queues = RabbitMQConfig.QUEUE)
    @Transactional
    public void processTranslation(TranslationMessage message) {
        log.info("Received translation job: translationId={}", message.getTranslationId());

        VideoTranslation translation = translationRepository.findById(message.getTranslationId())
                .orElseThrow(() -> {
                    log.warn("Translation not found: id={}, will be requeued for retry",
                            message.getTranslationId());
                    return new EntityNotFoundException(
                            "Translation not found: " + message.getTranslationId());
                });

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

        translation = translationRepository.save(translation);

        // Send real-time notification to the user
        notifyUser(translation);
    }

    private void notifyUser(VideoTranslation translation) {
        try {
            String userEmail = translation.getUploader().getEmail();
            TranslationResponse response = mapper.toResponse(translation);

            messagingTemplate.convertAndSendToUser(
                    userEmail,
                    "/queue/translation/status",
                    response
            );

            log.info("Sent translation notification to user: {}, translationId: {}",
                    userEmail, translation.getId());
        } catch (Exception e) {
            // Don't fail the translation if notification fails
            log.warn("Failed to send translation notification: {}", e.getMessage());
        }
    }
}
