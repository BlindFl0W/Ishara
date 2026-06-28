package com.ss.isharaback.repository;

import com.ss.isharaback.model.VideoTranslation;
import com.ss.isharaback.model.enums.TranslationStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;

public interface VideoTranslationRepository extends JpaRepository<VideoTranslation, Long> {

    /**
     * Atomically claims a PENDING row, flipping it to QUEUED, and returns the number of rows changed
     * (1 = this caller won the claim, 0 = someone else already moved it). This compare-and-set is the
     * single guard against double-enqueue: the DB evaluates {@code status = PENDING} against the
     * latest committed row, so exactly one of {client commit, recovery sweep} transitions it and
     * enqueues. A bulk update is used deliberately — it bypasses the persistence-context cache that
     * made a locked entity re-read return a stale PENDING.
     */
    @Modifying
    @Query("update VideoTranslation t set t.status = com.ss.isharaback.model.enums.TranslationStatus.QUEUED "
            + "where t.id = :id and t.status = com.ss.isharaback.model.enums.TranslationStatus.PENDING")
    int markQueuedIfPending(@Param("id") Long id);

    /** PENDING rows created before {@code cutoff} — recovery-sweep candidates (an upload whose object
     *  may be in storage but whose client {@code /commit} never arrived). */
    List<VideoTranslation> findByStatusAndCreatedAtBefore(TranslationStatus status, OffsetDateTime cutoff);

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

    /** Find translations whose video hasn't been deleted and were created before the cutoff. */
    List<VideoTranslation> findByVideoDeletedFalseAndCreatedAtBefore(OffsetDateTime cutoff);
}
