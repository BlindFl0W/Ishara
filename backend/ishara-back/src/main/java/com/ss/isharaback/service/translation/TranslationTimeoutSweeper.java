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
 * Fails translations stuck in a non-terminal state past a threshold — the safety net that
 * guarantees no row hangs forever if the worker dies mid-job or a result callback is never
 * delivered. Without it, a lost worker leaves the user staring at a perpetual "processing" state.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class TranslationTimeoutSweeper {

    private static final List<TranslationStatus> NON_TERMINAL = List.of(
            TranslationStatus.PENDING, TranslationStatus.QUEUED, TranslationStatus.PROCESSING);

    private final VideoTranslationRepository translationRepository;
    private final TranslationNotifier notifier;

    @Value("${translation.timeout.threshold-seconds:900}")
    private long thresholdSeconds;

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

