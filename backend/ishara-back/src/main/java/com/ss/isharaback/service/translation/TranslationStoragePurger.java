package com.ss.isharaback.service.translation;

import com.ss.isharaback.model.VideoTranslation;
import com.ss.isharaback.repository.VideoTranslationRepository;
import com.ss.isharaback.service.MinioStorageService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.OffsetDateTime;
import java.util.List;

/**
 * Reclaims storage by automatically deleting the source video from MinIO for any translation 
 * that has been in the system past the retention window (e.g. 30 days), regardless of its terminal state.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class TranslationStoragePurger {

    private final VideoTranslationRepository translationRepository;
    private final MinioStorageService minioStorageService;

    @Value("${translation.retention.video-retention-days:30}")
    private long retentionDays;

    /**
     * Runs daily. Finds translations created more than `retentionDays` ago whose video has not yet been deleted.
     */
    @Scheduled(fixedDelayString = "86400000") // 24 hours
    public void purgeOldVideos() {
        OffsetDateTime cutoff = OffsetDateTime.now().minusDays(retentionDays);
        List<VideoTranslation> candidates = translationRepository.findByVideoDeletedFalseAndCreatedAtBefore(cutoff);

        if (candidates.isEmpty()) {
            return;
        }

        log.info("Found {} video translations older than {} days. Reclaiming storage...", candidates.size(), retentionDays);

        int deletedCount = 0;
        for (VideoTranslation t : candidates) {
            try {
                // Ignore missing file errors as they could've been deleted manually or not uploaded
                minioStorageService.deleteObject(t.getVideoPath());
                t.setVideoDeleted(true);
                translationRepository.save(t);
                deletedCount++;
            } catch (Exception e) {
                log.error("Failed to delete video object {} for translation id={}", t.getVideoPath(), t.getId(), e);
            }
        }
        
        if (deletedCount > 0) {
            log.info("Successfully deleted {}/{} old videos.", deletedCount, candidates.size());
        }
    }
}
