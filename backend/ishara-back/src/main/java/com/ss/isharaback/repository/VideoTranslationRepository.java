package com.ss.isharaback.repository;

import com.ss.isharaback.model.VideoTranslation;
import com.ss.isharaback.model.enums.TranslationStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface VideoTranslationRepository extends JpaRepository<VideoTranslation, Long> {
    List<VideoTranslation> findByUploader_IdOrderByCreatedAtDesc(Long userId);

    /** Find a translation by its stored object key and status — used to reconcile storage events. */
    Optional<VideoTranslation> findByVideoPathAndStatus(String videoPath, TranslationStatus status);

    Page<VideoTranslation> findByUploader_Id(Long userId, Pageable pageable);

    Page<VideoTranslation> findByUploader_IdAndStatus(Long userId, TranslationStatus status, Pageable pageable);

    /** Non-terminal translations not touched since {@code cutoff} — candidates for the timeout sweep. */
    List<VideoTranslation> findByStatusInAndUpdatedAtBefore(Collection<TranslationStatus> statuses, OffsetDateTime cutoff);

    /** Count of a user's translations currently in a non-terminal state (concurrency quota). */
    long countByUploader_IdAndStatusIn(Long userId, Collection<TranslationStatus> statuses);

    /** Count of a user's translations created since {@code since} (daily-count quota). */
    long countByUploader_IdAndCreatedAtAfter(Long userId, OffsetDateTime since);

    /** Total declared upload bytes for a user since {@code since} (daily-bytes quota). */
    @Query("select coalesce(sum(t.sizeBytes), 0) from VideoTranslation t "
            + "where t.uploader.id = :userId and t.createdAt > :since")
    long sumSizeBytesByUploaderSince(@Param("userId") Long userId, @Param("since") OffsetDateTime since);
}
