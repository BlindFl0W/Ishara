package com.ss.isharaback.service;

import com.ss.isharaback.dto.translation.AITranslationResult;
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
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
@RequiredArgsConstructor
@Slf4j
public class VideoTranslationService {

    private final VideoTranslationRepository translationRepository;
    private final UserRepository userRepository;
    private final LanguageRepository languageRepository;
    private final AIService aiService;
    private final VideoTranslationMapper mapper;

    @Transactional
    public TranslationResponse translate(TranslationRequest request) {

        User uploader = userRepository.findByEmail(request.getUserEmail())
                .orElseThrow(() -> new EntityNotFoundException("User not found: " + request.getUserEmail()));

        Language sourceLang = languageRepository.findById(request.getSourceLanguageCode())
                .orElseThrow(() -> new EntityNotFoundException("Language not found: " + request.getSourceLanguageCode()));

        Language targetLang = languageRepository.findById(request.getTargetLanguageCode())
                .orElseThrow(() -> new EntityNotFoundException("Language not found: " + request.getTargetLanguageCode()));

        VideoTranslation translation = VideoTranslation.builder()
                .uploader(uploader)
                .sourceSignLanguage(sourceLang)
                .targetSpokenLanguage(targetLang)
                .status(TranslationStatus.PROCESSING)
                .videoTitle(request.getVideoTitle())
                .build();

        translation = translationRepository.save(translation);

        try {
            AITranslationResult result = aiService.translate(
                    request.getVideo(),
                    request.getSourceLanguageCode(),
                    request.getTargetLanguageCode()
            );

            translation.setTranslatedText(result.getTranslatedText());
            translation.setGlosses(result.getGlosses());
            translation.setStatus(TranslationStatus.COMPLETED);

        } catch (Exception e) {
            translation.setStatus(TranslationStatus.FAILED);
            translation.setErrorMessage(e.getMessage());
            log.error("Translation failed for user={}: {}", request.getUserEmail(), e.getMessage());
        }

        return mapper.toResponse(translationRepository.save(translation));
    }

    @Transactional(readOnly = true)
    public List<TranslationResponse> getHistoryForUser(String userEmail) {
        User user = userRepository.findByEmail(userEmail)
                .orElseThrow(() -> new EntityNotFoundException("User not found: " + userEmail));

        return translationRepository.findByUploader_IdOrderByCreatedAtDesc(user.getId())
                .stream()
                .map(mapper::toResponse)
                .toList();
    }

    @Transactional(readOnly = true)
    public TranslationResponse getById(Long translationId) {
        return translationRepository.findById(translationId)
                .map(mapper::toResponse)
                .orElseThrow(() -> new EntityNotFoundException("Translation not found: " + translationId));
    }
}