package com.ss.isharaback.service.translation;

import com.ss.isharaback.exception.QuotaExceededException;
import com.ss.isharaback.model.enums.TranslationStatus;
import com.ss.isharaback.repository.VideoTranslationRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.OffsetDateTime;
import java.util.List;

/**
 * Owns all quota-enforcement logic for the upload flow: the short-window rate limiter,
 * the concurrent-jobs cap, and the daily count + byte limits.
 * <p>
 * {@link UploadRateLimiter} stays as-is (the token-bucket is a pure utility);
 * this service composes it with the repository-backed quota checks so that
 * {@link TranslationUploadService} has a single {@code enforce(userId, sizeBytes)} call.
 */
@Service
@RequiredArgsConstructor
public class TranslationQuotaService {

    private final VideoTranslationRepository translationRepository;
    private final UploadRateLimiter rateLimiter;

    private static final List<TranslationStatus> NON_TERMINAL = List.of(
            TranslationStatus.PENDING, TranslationStatus.QUEUED, TranslationStatus.PROCESSING);

    @Value("${translation.quota.max-concurrent:3}")
    private int maxConcurrent;

    @Value("${translation.quota.max-per-day:50}")
    private int maxPerDay;

    @Value("${translation.quota.max-bytes-per-day:2147483648}") // 2 GiB
    private long maxBytesPerDay;

    /**
     * Enforces all upload quotas for {@code userId} + the declared {@code sizeBytes}.
     *
     * @throws QuotaExceededException on any breach (HTTP 429 via GlobalExceptionHandler)
     */
    public void enforce(Long userId, long sizeBytes) {
        if (!rateLimiter.tryAcquire(userId)) {
            throw new QuotaExceededException("Too many upload requests. Please wait a moment and try again.");
        }

        long inProgress = translationRepository.countByUploader_IdAndStatusIn(userId, NON_TERMINAL);
        if (inProgress >= maxConcurrent) {
            throw new QuotaExceededException(
                    "You have too many translations in progress. Please wait for them to finish before uploading more.");
        }

        OffsetDateTime dayAgo = OffsetDateTime.now().minusHours(24);
        if (translationRepository.countByUploader_IdAndCreatedAtAfter(userId, dayAgo) >= maxPerDay) {
            throw new QuotaExceededException("Daily upload limit reached. Please try again tomorrow.");
        }

        long bytesToday = translationRepository.sumSizeBytesByUploaderSince(userId, dayAgo);
        if (bytesToday + sizeBytes > maxBytesPerDay) {
            throw new QuotaExceededException("Daily upload size limit reached. Please try again tomorrow.");
        }
    }
}
