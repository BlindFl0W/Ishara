package com.ss.isharaback.service.translation;

import com.ss.isharaback.dto.translation.TranslationResponse;
import com.ss.isharaback.mapper.VideoTranslationMapper;
import com.ss.isharaback.model.VideoTranslation;
import com.ss.isharaback.model.enums.TranslationStatus;
import com.ss.isharaback.repository.VideoTranslationRepository;
import com.ss.isharaback.service.MinioStorageService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Handles state transitions on existing translation rows: retry, cancel, and delete.
 * <p>
 * This is the pure lifecycle path — it never creates rows (that is {@link TranslationUploadService})
 * and never queries without side effects (that is {@link TranslationQueryService}).
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class TranslationLifecycleService {

    private final VideoTranslationRepository translationRepository;
    private final MinioStorageService minioStorageService;
    private final TranslationJobPublisher jobPublisher;
    private final TranslationAccessGuard accessGuard;
    private final VideoTranslationMapper mapper;

    /**
     * Retries a failed translation by resetting its status and re-publishing to RabbitMQ.
     * The video is still in MinIO, so no re-upload is needed.
     */
    @Transactional
    public TranslationResponse retryTranslation(Long translationId, String userEmail) {
        VideoTranslation translation = accessGuard.loadOwned(translationId, userEmail);

        if (translation.getStatus() != TranslationStatus.FAILED) {
            throw new IllegalStateException("Only failed translations can be retried");
        }

        translation.setStatus(TranslationStatus.PROCESSING);
        translation.setErrorMessage(null);
        translation.setTranslatedText(null);
        translation.setGlosses(null);
        translation = translationRepository.save(translation);

        // Re-publish to RabbitMQ — the video is still in MinIO, so no re-upload is needed
        jobPublisher.enqueueAfterCommit(translation);

        log.info("Translation retry submitted: id={}, user={}", translationId, userEmail);

        return mapper.toResponse(translation);
    }

    /**
     * Cancels an in-progress translation. Marks the row CANCELLED (a terminal state), so any late
     * result the worker still posts is ignored by the callback handler. NOTE: the worker is not
     * forcibly stopped (no Celery revoke yet); with prefetch=1 it simply finishes the current job
     * and its result is dropped.
     */
    @Transactional
    public TranslationResponse cancelTranslation(Long translationId, String userEmail) {
        VideoTranslation translation = accessGuard.loadOwned(translationId, userEmail);

        if (translation.getStatus() == TranslationStatus.COMPLETED
                || translation.getStatus() == TranslationStatus.FAILED
                || translation.getStatus() == TranslationStatus.CANCELLED) {
            throw new IllegalStateException("Only an in-progress translation can be cancelled");
        }

        translation.setStatus(TranslationStatus.CANCELLED);
        translation.setStage(null);
        translation.setErrorMessage("Cancelled by user");
        translation = translationRepository.save(translation);

        log.info("Translation cancelled: id={}, user={}", translationId, userEmail);
        return mapper.toResponse(translation);
    }

    /**
     * Deletes a translation and its video from MinIO. MinIO errors are swallowed so the DB row
     * is always removed even when the object is already gone.
     */
    @Transactional
    public void deleteTranslation(Long translationId, String userEmail) {
        VideoTranslation translation = accessGuard.loadOwned(translationId, userEmail);

        if (translation.getVideoPath() != null) {
            try {
                minioStorageService.deleteVideo(translation.getVideoPath());
            } catch (Exception e) {
                log.warn("Failed to delete video from MinIO for translation {}: {}", translationId, e.getMessage());
                // Continue with DB deletion even if MinIO cleanup fails
            }
        }

        translationRepository.delete(translation);
        log.info("Translation deleted: id={}, user={}", translationId, userEmail);
    }
}
