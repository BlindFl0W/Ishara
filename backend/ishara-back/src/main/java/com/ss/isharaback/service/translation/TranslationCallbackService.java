package com.ss.isharaback.service.translation;

import com.ss.isharaback.dto.translation.TranslationCallback;
import com.ss.isharaback.model.VideoTranslation;
import com.ss.isharaback.model.enums.TranslationStatus;
import com.ss.isharaback.repository.VideoTranslationRepository;
import com.ss.isharaback.service.MinioStorageService;
import com.ss.isharaback.util.TextSanitizer;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Applies worker callbacks to translation rows and notifies the user.
 * <p>
 * Responsibilities: {@code processCallback} (terminal result) and {@code recordStage}
 * (progress ping). Sanitization is delegated to {@link TextSanitizer}; STOMP notification
 * is delegated to {@link TranslationNotifier}; optional video cleanup goes through
 * {@link MinioStorageService}.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class TranslationCallbackService {

    private final VideoTranslationRepository translationRepository;
    private final MinioStorageService minioStorageService;
    private final TranslationNotifier notifier;
    private final TextSanitizer textSanitizer;

    /** When true, the source video is removed from storage once a translation completes. */
    @Value("${translation.delete-video-after-complete:false}")
    private boolean deleteVideoAfterComplete;

    /**
     * Applies a terminal result callback from the AI worker to the translation row.
     * Idempotent: already-terminal rows are silently ignored.
     */
    @Transactional
    public void processCallback(Long id, TranslationCallback callback) {
        if (callback.getTraceId() != null) {
            org.slf4j.MDC.put("traceId", callback.getTraceId());
        }
        try {
            log.info("Received callback for translation id={}: status={}", id, callback.getStatus());

            VideoTranslation translation = translationRepository.findById(id)
                    .orElseThrow(() -> {
                        log.error("Translation not found: id={}", id);
                        return new EntityNotFoundException("Translation not found: " + id);
                    });

            if (isTerminal(translation.getStatus())) {
                log.info("Ignoring callback for id={}: already terminal ({}, deliveryId={})",
                        id, translation.getStatus(), callback.getDeliveryId());
                return;
            }

            try {
                translation.setResultDeliveryId(callback.getDeliveryId());
                translation.setStage(null);
                if ("COMPLETED".equalsIgnoreCase(callback.getStatus())) {
                    translation.setTranslatedText(textSanitizer.sanitizeResultText(callback.getTranslatedText()));
                    translation.setSourceText(textSanitizer.sanitizeResultText(callback.getSourceText()));
                    translation.setGlosses(callback.getGlosses());
                    translation.setProcessingTimeMs(callback.getProcessingTimeMs());
                    translation.setStatus(TranslationStatus.COMPLETED);
                    translation.setErrorMessage(null);
                    log.info("Translation completed successfully for id={} (totalMs={}, extractionMs={}, recognitionMs={}, translationMs={})", 
                            id, callback.getProcessingTimeMs(), callback.getExtractionTimeMs(), callback.getRecognitionTimeMs(), callback.getTranslationTimeMs());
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

            notifier.pushStatus(translation);

            // Optional storage reclaim: drop the source video once translated (opt-in; off by default).
            if (deleteVideoAfterComplete
                    && translation.getStatus() == TranslationStatus.COMPLETED
                    && translation.getVideoPath() != null) {
                try {
                    minioStorageService.deleteVideo(translation.getVideoPath());
                } catch (Exception e) {
                    log.warn("Failed to delete source video for completed translation {}: {}", id, e.getMessage());
                }
            }
        } finally {
            if (callback.getTraceId() != null) {
                org.slf4j.MDC.remove("traceId");
            }
        }
    }

    /**
     * Records a best-effort progress stage from the worker. Flips QUEUED→PROCESSING on the first
     * stage and pushes the updated status so the UI can show a live stepper. No-op once terminal.
     */
    @Transactional
    public void recordStage(Long id, String stage) {
        VideoTranslation translation = translationRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Translation not found: " + id));

        if (isTerminal(translation.getStatus())) {
            return;
        }

        translation.setStatus(TranslationStatus.PROCESSING);
        translation.setStage(stage);
        translation = translationRepository.save(translation);
        notifier.pushStatus(translation);
    }

    private boolean isTerminal(TranslationStatus status) {
        return status == TranslationStatus.COMPLETED
                || status == TranslationStatus.FAILED
                || status == TranslationStatus.CANCELLED;
    }
}
