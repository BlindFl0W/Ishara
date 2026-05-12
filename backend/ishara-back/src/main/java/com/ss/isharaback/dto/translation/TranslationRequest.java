package com.ss.isharaback.dto.translation;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import org.springframework.web.multipart.MultipartFile;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class TranslationRequest {
    private String userEmail;
    private String sourceLanguageCode;
    private String targetLanguageCode;
    private MultipartFile video;
    private String videoTitle; // optional
}