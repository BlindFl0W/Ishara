package com.ss.isharaback.service.translation;

import com.ss.isharaback.model.VideoTranslation;
import com.ss.isharaback.model.enums.TranslationStatus;
import com.ss.isharaback.repository.VideoTranslationRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.List;

/**
 * Two scheduled safety nets for the async pipeline:
 * <ul>
 *   <li><b>Recovery</b> ({@link #recoverAbandonedUploads}) — re-queues an abandoned-but-uploaded
 *       translation: a PENDING row old enough that the client {@code /commit} would already have
 *       happened (the tab was closed after the PUT) whose object is actually in storage. This
 *       replaces the real-time MinIO {@code ObjectCreated} backstop, which fired <em>concurrently</em>
 *       with {@code /commit} and double-enqueued. As a periodic reconciliation it only ever touches
 *       rows the happy path has finished with, so there is no race.</li>
 *   <li><b>Timeout</b> ({@link #failStuckTranslations}) — fails any non-terminal row stuck past the
 *       threshold, so no row hangs forever if the worker dies mid-job or a callback is never
 *       delivered.</li>
 * </ul>
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class TranslationTimeoutSweeper {

    private static final List<TranslationStatus> NON_TERMINAL = List.of(
            TranslationStatus.PENDING, TranslationStatus.QUEUED, TranslationStatus.PROCESSING);

    private final VideoTranslationRepository translationRepository;
    private final TranslationUploadService uploadService;
    private final TranslationNotifier notifier;

    @Value("${translation.timeout.threshold-seconds:900}")
    private long thresholdSeconds;

    @Value("${translation.reconcile.abandoned-grace-seconds:120}")
    private long reconcileGraceSeconds;

    /**
     * Re-queues abandoned uploads — PENDING rows older than the grace whose object is in storage.
     * Intentionally not {@code @Transactional}: each reconcile runs in its own transaction via the
     * upload service, so a single bad row can't roll back the rest of the batch.
     */
    @Scheduled(fixedDelayString = "${translation.timeout.sweep-interval-ms:60000}")
    public void recoverAbandonedUploads() {
        OffsetDateTime cutoff = OffsetDateTime.now().minusSeconds(reconcileGraceSeconds);
        List<VideoTranslation> candidates =
                translationRepository.findByStatusAndCreatedAtBefore(TranslationStatus.PENDING, cutoff);
        for (VideoTranslation t : candidates) {
            uploadService.reconcilePendingUpload(t.getId());
        }
    }

    @Scheduled(fixedDelayString = "${translation.timeout.sweep-interval-ms:60000}")
    @Transactional
    public void failStuckTranslations() {
        OffsetDateTime cutoff = OffsetDateTime.now().minusSeconds(thresholdSeconds);
        List<VideoTranslation> stuck = translationRepository.findByStatusInAndUpdatedAtBefore(NON_TERMINAL, cutoff);
        if (stuck.isEmpty()) {
            return;
        }

        for (VideoTranslation t : stuck) {
            TranslationStatus previous = t.getStatus();
            t.setStatus(TranslationStatus.FAILED);
            t.setErrorMessage("Translation timed out — the processor did not respond in time. Please try again.");
            translationRepository.save(t);
            notifier.pushStatus(t);
            log.warn("Swept stuck translation id={} (was {}, idle >{}s)", t.getId(), previous, thresholdSeconds);
        }
    }
}
