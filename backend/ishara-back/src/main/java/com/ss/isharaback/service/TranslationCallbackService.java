package com.ss.isharaback.service;

import com.ss.isharaback.dto.translation.TranslationCallback;
import com.ss.isharaback.dto.translation.TranslationResponse;
import com.ss.isharaback.mapper.VideoTranslationMapper;
import com.ss.isharaback.model.VideoTranslation;
import com.ss.isharaback.model.enums.TranslationStatus;
import com.ss.isharaback.repository.VideoTranslationRepository;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Slf4j
public class TranslationCallbackService {

    private final VideoTranslationRepository translationRepository;
    private final SimpMessagingTemplate messagingTemplate;
    private final VideoTranslationMapper mapper;

    @Transactional
    public void processCallback(Long id, TranslationCallback callback) {
        log.info("Received callback for translation id={}: status={}", id, callback.getStatus());

        VideoTranslation translation = translationRepository.findById(id)
                .orElseThrow(() -> {
                    log.error("Translation not found: id={}", id);
                    return new EntityNotFoundException("Translation not found: " + id);
                });

        try {
            if ("COMPLETED".equalsIgnoreCase(callback.getStatus())) {
                translation.setTranslatedText(callback.getTranslatedText());
                translation.setGlosses(callback.getGlosses());
                translation.setProcessingTimeMs(callback.getProcessingTimeMs());
                translation.setStatus(TranslationStatus.COMPLETED);
                translation.setErrorMessage(null);
                log.info("Translation completed successfully for id={}", id);
            } else {
                translation.setStatus(TranslationStatus.FAILED);
                translation.setErrorMessage(callback.getErrorMessage());
                log.warn("Translation failed for id={}, error={}", id, callback.getErrorMessage());
            }
        } catch (Exception e) {
            translation.setStatus(TranslationStatus.FAILED);
            translation.setErrorMessage(e.getMessage());
            log.error("Failed to process callback for id={}, error={}", id, e.getMessage());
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
            log.warn("Failed to send translation notification: {}", e.getMessage());
        }
    }
}
