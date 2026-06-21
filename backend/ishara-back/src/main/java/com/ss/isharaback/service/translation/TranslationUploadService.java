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
 * Responsibilities: {@code initUpload}, {@code commitUpload}, {@code reconcileFromStorageEvent},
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
                .orElseThrow(() -> new EntityNotFoundException("Language not found: " + request.getTargetLanguageCode()));

        uploadValidator.validateUploadMetadata(request.getFilename(), request.getSizeBytes(), request.getContentType());
        quotaService.enforce(uploader.getId(), request.getSizeBytes());

        String videoTitle = textSanitizer.sanitizeTitle(request.getVideoTitle());
        String extension = uploadValidator.parseExtension(request.getFilename());
        String objectKey = minioStorageService.buildObjectKey(uploader.getId(), extension);

        VideoTranslation translation = VideoTranslation.builder()
                .uploader(uploader)
                .sourceSignLanguage(sourceLang)
                .targetSpokenLanguage(targetLang)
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

        if (translation.getStatus() != TranslationStatus.PENDING) {
            throw new IllegalStateException("Upload already committed or not in a committable state");
        }

        queuePendingTranslation(translation);
        log.info("Upload committed: id={}, user={}", translationId, userEmail);

        return mapper.toResponse(translation);
    }

    /**
     * Storage-event backstop (pairs with the presigned direct upload). When MinIO reports an object
     * was created but the client never called commit (e.g. the tab closed after the PUT), this
     * finds the matching still-PENDING row and queues it — so an abandoned commit doesn't strand the
     * translation until the timeout sweeper fails it. Idempotent: only acts on PENDING rows.
     */
    @Transactional
    public void reconcileFromStorageEvent(String objectKey) {
        translationRepository.findByVideoPathAndStatus(objectKey, TranslationStatus.PENDING)
                .ifPresent(translation -> {
                    try {
                        queuePendingTranslation(translation);
                        log.info("Reconciled abandoned upload via storage event: id={}, key={}",
                                translation.getId(), objectKey);
                    } catch (InvalidFileException e) {
                        // Object not ready/invalid — leave PENDING; the sweeper handles it if it never commits.
                        log.warn("Storage-event reconcile skipped for key={}: {}", objectKey, e.getMessage());
                    }
                });
    }

    /**
     * Verifies the stored object, flips the row to QUEUED, and enqueues the job after commit.
     * Shared by the client commit path and the storage-event backstop.
     */
    private void queuePendingTranslation(VideoTranslation translation) {
        StoredObject object = minioStorageService.statObject(translation.getVideoPath())
                .orElseThrow(() -> new InvalidFileException(
                        "Uploaded video not found in storage — the upload may not have completed"));
        uploadValidator.validateStoredObject(object);

        translation.setStatus(TranslationStatus.QUEUED);
        translationRepository.save(translation);
        jobPublisher.enqueueAfterCommit(translation);
    }
}
