package com.ss.isharaback.dto.user;

import com.ss.isharaback.dto.language.LanguageDto;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.OffsetDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UserResponse {
    private Long id;
    private String name;
    private String email;
    private String avatarUrl;
    private LanguageDto preferredSignLanguage;
    private LanguageDto preferredCaptionLanguage;
    private LanguageDto preferredSpokenLanguage;
    private OffsetDateTime createdAt;
    private OffsetDateTime updatedAt;
}