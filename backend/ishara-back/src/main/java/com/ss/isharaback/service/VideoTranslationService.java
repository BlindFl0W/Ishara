package com.ss.isharaback.service;

import com.ss.isharaback.dto.response.PageResponse;
import com.ss.isharaback.dto.translation.TranslationMessage;
import com.ss.isharaback.dto.translation.TranslationRequest;
import com.ss.isharaback.dto.translation.TranslationResponse;
import com.ss.isharaback.mapper.VideoTranslationMapper;
import com.ss.isharaback.model.Language;
import com.ss.isharaback.model.User;
import com.ss.isharaback.model.VideoTranslation;
import com.ss.isharaback.model.enums.TranslationStatus;
import com.ss.isharaback.repository.LanguageRepository;
import com.ss.isharaback.repository.UserRepository;
import com.ss.isharaback.repository.VideoTranslationRepository;
import com.ss.isharaback.exception.AccessDeniedException;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

@Service
@RequiredArgsConstructor
@Slf4j
public class VideoTranslationService {

    private final VideoTranslationRepository translationRepository;
    private final UserRepository userRepository;
    private final LanguageRepository languageRepository;
    private final MinioStorageService minioStorageService;
    private final TranslationProducer translationProducer;
    private final VideoTranslationMapper mapper;

    /**
     * Uploads the video to MinIO, saves the translation record with PROCESSING status,
     * and publishes a message to RabbitMQ for async processing.
     * Returns immediately — the frontend should poll GET /translations/{id} for updates.
     */
    @Transactional
    public TranslationResponse translate(TranslationRequest request) {

        User uploader = userRepository.findByEmail(request.getUserEmail())
                .orElseThrow(() -> new EntityNotFoundException("User not found: " + request.getUserEmail()));

        Language sourceLang = languageRepository.findById(request.getSourceLanguageCode())
                .orElseThrow(() -> new EntityNotFoundException("Language not found: " + request.getSourceLanguageCode()));

        Language targetLang = languageRepository.findById(request.getTargetLanguageCode())
                .orElseThrow(() -> new EntityNotFoundException("Language not found: " + request.getTargetLanguageCode()));

        // Sanitize and validate video title
        String videoTitle = sanitizeTitle(request.getVideoTitle());

        // 1. Upload video to MinIO
        String objectKey = minioStorageService.uploadVideo(request.getVideo(), uploader.getId());

        // 2. Save translation record with PROCESSING status
        VideoTranslation translation = VideoTranslation.builder()
                .uploader(uploader)
                .sourceSignLanguage(sourceLang)
                .targetCaptionLanguage(targetLang)
                .status(TranslationStatus.PROCESSING)
                .videoTitle(videoTitle)
                .videoPath(objectKey)
                .build();

        translation = translationRepository.save(translation);

        // 3. Publish async processing request to RabbitMQ
        TranslationMessage message = TranslationMessage.builder()
                .translationId(translation.getId())
                .videoObjectKey(objectKey)
                .sourceLanguageCode(request.getSourceLanguageCode())
                .targetLanguageCode(request.getTargetLanguageCode())
                .build();
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                translationProducer.sendTranslationRequest(message);
            }
        });

        log.info("Translation submitted: id={}, user={}", translation.getId(), request.getUserEmail());

        return mapper.toResponse(translation);
    }

    /**
     * Retries a failed translation by resetting its status and re-publishing to RabbitMQ.
     * The video is still in MinIO, so no re-upload is needed.
     */
    @Transactional
    public TranslationResponse retryTranslation(Long translationId, String userEmail) {
        VideoTranslation translation = getOwnedTranslation(translationId, userEmail);

        if (translation.getStatus() != TranslationStatus.FAILED) {
            throw new IllegalStateException("Only failed translations can be retried");
        }

        // Reset status
        translation.setStatus(TranslationStatus.PROCESSING);
        translation.setErrorMessage(null);
        translation.setTranslatedText(null);
        translation.setGlosses(null);
        translation = translationRepository.save(translation);

        // Re-publish to RabbitMQ
        TranslationMessage message = TranslationMessage.builder()
                .translationId(translation.getId())
                .videoObjectKey(translation.getVideoPath())
                .sourceLanguageCode(translation.getSourceSignLanguage().getCode())
                .targetLanguageCode(translation.getTargetCaptionLanguage().getCode())
                .build();

        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                translationProducer.sendTranslationRequest(message);
            }
        });

        log.info("Translation retry submitted: id={}, user={}", translationId, userEmail);

        return mapper.toResponse(translation);
    }

    /**
     * Deletes a translation and its video from MinIO.
     */
    @Transactional
    public void deleteTranslation(Long translationId, String userEmail) {
        VideoTranslation translation = getOwnedTranslation(translationId, userEmail);

        // Delete video from MinIO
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

    /**
     * Returns paginated translation history for a user, optionally filtered by status.
     */
    @Transactional(readOnly = true)
    public PageResponse<TranslationResponse> getHistoryForUser(String userEmail, TranslationStatus status, Pageable pageable) {
        User user = userRepository.findByEmail(userEmail)
                .orElseThrow(() -> new EntityNotFoundException("User not found: " + userEmail));

        Page<VideoTranslation> page;
        if (status != null) {
            page = translationRepository.findByUploader_IdAndStatus(user.getId(), status, pageable);
        } else {
            page = translationRepository.findByUploader_Id(user.getId(), pageable);
        }

        return PageResponse.<TranslationResponse>builder()
                .content(page.getContent().stream().map(mapper::toResponse).toList())
                .pageNumber(page.getNumber())
                .pageSize(page.getSize())
                .totalElements(page.getTotalElements())
                .totalPages(page.getTotalPages())
                .first(page.isFirst())
                .last(page.isLast())
                .empty(page.isEmpty())
                .build();
    }

    @Transactional(readOnly = true)
    public TranslationResponse getById(Long translationId, String userEmail) {
        return mapper.toResponse(getOwnedTranslation(translationId, userEmail));
    }

    /**
     * Sanitizes and validates the video title.
     * Strips HTML tags, normalizes whitespace, and enforces max length.
     */
    private String sanitizeTitle(String title) {
        if (title == null) {
            return null;
        }
        title = title.strip();
        // Strip HTML/script tags
        title = title.replaceAll("<[^>]*>", "").replaceAll("[\\r\\n]+", " ");
        if (title.isBlank()) {
            return null;
        }
        if (title.length() > 255) {
            throw new com.ss.isharaback.exception.InvalidFileException(
                    "Video title must not exceed 255 characters");
        }
        return title;
    }

    /**
     * Loads a translation and verifies the requesting user owns it.
     */
    private VideoTranslation getOwnedTranslation(Long translationId, String userEmail) {
        VideoTranslation translation = translationRepository.findById(translationId)
                .orElseThrow(() -> new EntityNotFoundException("Translation not found: " + translationId));

        if (!translation.getUploader().getEmail().equals(userEmail)) {
            throw new AccessDeniedException("You do not own this translation");
        }

        return translation;
    }
}