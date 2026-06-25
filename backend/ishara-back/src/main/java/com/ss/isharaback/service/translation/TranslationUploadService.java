package com.ss.isharaback.service.translation;

import com.ss.isharaback.dto.translation.InitUploadRequest;
import com.ss.isharaback.dto.translation.InitUploadResponse;
import com.ss.isharaback.dto.translation.TranslationResponse;
import com.ss.isharaback.exception.InvalidFileException;
import com.ss.isharaback.mapper.VideoTranslationMapper;
import com.ss.isharaback.model.Language;
import com.ss.isharaback.model.User;
import com.ss.isharaback.model.VideoTranslation;
import com.ss.isharaback.model.enums.TranslationStatus;
import com.ss.isharaback.repository.LanguageRepository;
import com.ss.isharaback.repository.UserRepository;
import com.ss.isharaback.repository.VideoTranslationRepository;
import com.ss.isharaback.service.MinioStorageService;
import com.ss.isharaback.dto.storage.StoredObject;
import com.ss.isharaback.util.TextSanitizer;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Handles the create/write path for video translations.
 * <p>
 * Responsibilities: {@code initUpload}, {@code commitUpload}, {@code reconcilePendingUpload},
 * and the private {@code queuePendingTranslation} helper. All other concerns are delegated to
 * focused collaborators.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class TranslationUploadService {

    private final VideoTranslationRepository translationRepository;
    private final UserRepository userRepository;
    private final LanguageRepository languageRepository;
    private final MinioStorageService minioStorageService;
    private final VideoUploadValidator uploadValidator;
    private final TranslationQuotaService quotaService;
    private final TranslationJobPublisher jobPublisher;
    private final TranslationAccessGuard accessGuard;
    private final VideoTranslationMapper mapper;
    private final TextSanitizer textSanitizer;

    @Value("${minio.presign.put-ttl-seconds:600}")
    private long presignPutTtlSeconds;

    /**
     * Step 1 of the direct-upload flow. Validates metadata + languages, reserves a PENDING
     * translation row, and returns a presigned PUT URL the browser uploads the video to directly
     * (MinIO), bypassing the backend. No bytes pass through Spring.
     */
    @Transactional
    public InitUploadResponse initUpload(InitUploadRequest request, String userEmail) {
        User uploader = userRepository.findByEmail(userEmail)
                .orElseThrow(() -> new EntityNotFoundException("User not found: " + userEmail));

        Language sourceLang = languageRepository.findById(request.getSourceLanguageCode())
                .orElseThrow(() -> new EntityNotFoundException("Language not found: " + request.getSourceLanguageCode()));

        Language targetLang = languageRepository.findById(request.getTargetLanguageCode())
                .filter(lang -> lang.getType() == com.ss.isharaback.model.enums.LanguageType.TRANSLATION)
                .orElseThrow(() -> new EntityNotFoundException("Translation language not found or invalid type: " + request.getTargetLanguageCode()));

        uploadValidator.validateUploadMetadata(request.getFilename(), request.getSizeBytes(), request.getContentType());
        quotaService.enforce(uploader.getId(), request.getSizeBytes());

        String videoTitle = textSanitizer.sanitizeTitle(request.getVideoTitle());
        String extension = uploadValidator.parseExtension(request.getFilename());
        String objectKey = minioStorageService.buildObjectKey(uploader.getId(), extension);

        VideoTranslation translation = VideoTranslation.builder()
                .uploader(uploader)
                .sourceSignLanguage(sourceLang)
                .targetOutputLanguage(targetLang)
                .status(TranslationStatus.PENDING)
                .videoTitle(videoTitle)
                .videoPath(objectKey)
                .sizeBytes(request.getSizeBytes())
                .build();
        translation = translationRepository.save(translation);

        String uploadUrl = minioStorageService.presignPutUrl(objectKey, presignPutTtlSeconds);

        log.info("Upload init: id={}, user={}, key={}", translation.getId(), userEmail, objectKey);

        return InitUploadResponse.builder()
                .translationId(translation.getId())
                .uploadUrl(uploadUrl)
                .objectKey(objectKey)
                .build();
    }

    /**
     * Step 2 of the direct-upload flow. Confirms the browser actually stored the object, then flips
     * the row to QUEUED and enqueues the processing job (after the transaction commits).
     */
    @Transactional
    public TranslationResponse commitUpload(Long translationId, String userEmail) {
        VideoTranslation translation = accessGuard.loadOwned(translationId, userEmail);

        switch (translation.getStatus()) {
            case PENDING -> queuePendingTranslation(translation);
            case QUEUED  -> log.info("Commit no-op — already QUEUED (recovery sweep won the race): id={}", translationId);
            default      -> throw new IllegalStateException("Upload already processed or not in a committable state");
        }
        log.info("Upload committed: id={}, user={}", translationId, userEmail);

        return mapper.toResponse(translation);
    }

    /**
     * Recovery backstop for an abandoned commit. Called by {@link TranslationTimeoutSweeper} for
     * PENDING rows old enough that a normal {@code /commit} would already have happened (the tab was
     * closed after the PUT). If the object is actually in storage it is queued; otherwise the row is
     * left PENDING for the timeout sweep to fail.
     * <p>
     * This runs on a periodic schedule rather than a real-time MinIO event, so it only ever touches
     * rows the happy path has finished with — there is no race with {@code /commit} (and the atomic
     * claim in {@link #queuePendingTranslation} guards the rare slow-upload overlap anyway).
     */
    @Transactional
    public void reconcilePendingUpload(Long id) {
        translationRepository.findById(id)
                .filter(t -> t.getStatus() == TranslationStatus.PENDING)
                .ifPresent(translation -> {
                    try {
                        queuePendingTranslation(translation);
                        log.info("Recovered abandoned upload via sweep: id={}", id);
                    } catch (InvalidFileException e) {
                        // Object not in storage yet — leave PENDING; the timeout sweep fails it if it never lands.
                        log.debug("Recovery skipped for id={}: {}", id, e.getMessage());
                    }
                });
    }

    /**
     * Verifies the stored object then atomically claims the row (PENDING→QUEUED) and enqueues the job
     * after commit. Shared by the client commit path and the recovery sweep.
     *
     * <p>The PENDING→QUEUED flip is a compare-and-set ({@link VideoTranslationRepository#markQueuedIfPending}),
     * so if two paths ever race only one wins the claim and enqueues — the loser is a no-op.
     */
    private void queuePendingTranslation(VideoTranslation translation) {
        StoredObject object = minioStorageService.statObject(translation.getVideoPath())
                .orElseThrow(() -> new InvalidFileException(
                        "Uploaded video not found in storage — the upload may not have completed"));
        uploadValidator.validateStoredObject(object);

        int claimed = translationRepository.markQueuedIfPending(translation.getId());
        // Reflect the committed state on the managed entity (for the commit response / job message)
        // whether we won the claim — the row is QUEUED either way.
        translation.setStatus(TranslationStatus.QUEUED);
        if (claimed == 0) {
            log.info("Skip enqueue — already queued by another path: id={}", translation.getId());
            return;
        }
        jobPublisher.enqueueAfterCommit(translation);
    }
}
