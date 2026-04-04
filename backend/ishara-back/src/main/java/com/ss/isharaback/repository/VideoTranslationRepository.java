package com.ss.isharaback.repository;

import com.ss.isharaback.model.VideoTranslation;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface VideoTranslationRepository extends JpaRepository<VideoTranslation, Long> {
    List<VideoTranslation> findByUploader_IdOrderByCreatedAtDesc(Long userId);
}
