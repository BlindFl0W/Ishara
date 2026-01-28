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
    private String username;
    private String email;
    private LanguageDto preferredSignLanguage;
    private LanguageDto preferredCaptionLanguage;
    private OffsetDateTime createdAt;
    private OffsetDateTime updatedAt;
}