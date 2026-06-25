package com.ss.isharaback.dto.translation;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Request to begin a direct-to-MinIO upload. The client sends only metadata; the backend validates
 * it, reserves a translation row, and returns a presigned PUT URL the browser uploads to directly.
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class InitUploadRequest {

    @NotBlank(message = "filename is required")
    private String filename;

    @Positive(message = "sizeBytes must be positive")
    private long sizeBytes;

    @NotBlank(message = "contentType is required")
    private String contentType;

    @NotBlank(message = "sourceLanguage is required")
    private String sourceLanguageCode;

    @NotBlank(message = "targetLanguage is required")
    private String targetLanguageCode;

    /** Optional human-friendly title; sanitized server-side. */
    private String videoTitle;
}
