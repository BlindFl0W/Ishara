package com.ss.isharaback.service;

import com.ss.isharaback.dto.language.LanguageDto;
import com.ss.isharaback.exception.ResourceNotFoundException;
import com.ss.isharaback.mapper.LanguageMapper;
import com.ss.isharaback.model.Language;
import com.ss.isharaback.model.enums.LanguageType;
import com.ss.isharaback.repository.LanguageRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
@RequiredArgsConstructor
@Slf4j
@Transactional(readOnly = true)
public class LanguageService {

    private final LanguageRepository languageRepository;
    private final LanguageMapper languageMapper;

    @Cacheable("languages")
    public List<LanguageDto> getAllLanguages() {
        log.debug("Fetching all languages");
        List<Language> languages = languageRepository.findAll();
        return languageMapper.toDtoList(languages);
    }

    public List<LanguageDto> getSignLanguages() {
        log.debug("Fetching sign languages");
        List<Language> languages = languageRepository.findByType(LanguageType.SIGN);
        return languageMapper.toDtoList(languages);
    }

    public List<LanguageDto> getCaptionLanguages() {
        log.debug("Fetching caption languages");
        List<Language> languages = languageRepository.findByType(LanguageType.CAPTION_SPOKEN);
        return languageMapper.toDtoList(languages);
    }

    public List<LanguageDto> getTranslationLanguages() {
        log.debug("Fetching translation languages");
        List<Language> languages = languageRepository.findByType(LanguageType.TRANSLATION);
        return languageMapper.toDtoList(languages);
    }

    public LanguageDto getLanguage(String code) {
        log.debug("Fetching language with code: {}", code);
        Language language = languageRepository.findById(code)
                .orElseThrow(() -> new ResourceNotFoundException("Language not found: " + code));
        return languageMapper.toDto(language);
    }
}