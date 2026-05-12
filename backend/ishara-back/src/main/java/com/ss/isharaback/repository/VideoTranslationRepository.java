package com.ss.isharaback.repository;

import com.ss.isharaback.model.VideoTranslation;
import com.ss.isharaback.model.enums.TranslationStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface VideoTranslationRepository extends JpaRepository<VideoTranslation, Long> {
    List<VideoTranslation> findByUploader_IdOrderByCreatedAtDesc(Long userId);

    Page<VideoTranslation> findByUploader_Id(Long userId, Pageable pageable);

    Page<VideoTranslation> findByUploader_IdAndStatus(Long userId, TranslationStatus status, Pageable pageable);
}
