package com.ss.isharaback.mapper;

import com.ss.isharaback.dto.language.LanguageDto;
import com.ss.isharaback.model.Language;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.stream.Collectors;

@Component
public class LanguageMapper {

    /**
     * Convert Language entity to LanguageDto
     */
    public LanguageDto toDto(Language language) {
        if (language == null) {
            return null;
        }

        return LanguageDto.builder()
                .code(language.getCode())
                .name(language.getName())
                .type(language.getType())
                .build();
    }

    /**
     * Convert a list of Language entities to list of LanguageDto
     */
    public List<LanguageDto> toDtoList(List<Language> languages) {
        if (languages == null) {
            return null;
        }

        return languages.stream()
                .map(this::toDto)
                .collect(Collectors.toList());
    }
}