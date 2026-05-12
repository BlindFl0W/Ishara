package com.ss.isharaback.controller;

import com.ss.isharaback.dto.response.ApiResponse;
import com.ss.isharaback.dto.response.PageResponse;
import com.ss.isharaback.dto.translation.TranslationRequest;
import com.ss.isharaback.dto.translation.TranslationResponse;
import com.ss.isharaback.model.enums.TranslationStatus;
import com.ss.isharaback.service.VideoTranslationService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/translations")
@RequiredArgsConstructor
public class VideoTranslationController {

    private final VideoTranslationService translationService;

    /**
     * Upload a video and start async translation.
     * Returns immediately with PROCESSING status and a translation ID.
     * The frontend should poll GET /api/translations/{id} for updates.
     */
    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<ApiResponse<TranslationResponse>> translate(
            @AuthenticationPrincipal UserDetails userDetails,
            @RequestParam("video") MultipartFile video,
            @RequestParam("sourceLanguage") String sourceLanguageCode,
            @RequestParam("targetLanguage") String targetLanguageCode,
            @RequestParam(value = "videoTitle", required = false) String videoTitle) {

        TranslationRequest request = TranslationRequest.builder()
                .userEmail(userDetails.getUsername())
                .video(video)
                .sourceLanguageCode(sourceLanguageCode)
                .targetLanguageCode(targetLanguageCode)
                .videoTitle(videoTitle)
                .build();

        return ResponseEntity.ok(ApiResponse.success("Translation submitted", translationService.translate(request)));
    }

    /**
     * Poll translation status by ID.
     */
    @GetMapping("/{id}")
    public ResponseEntity<ApiResponse<TranslationResponse>> getById(
            @AuthenticationPrincipal UserDetails userDetails,
            @PathVariable Long id) {
        return ResponseEntity.ok(ApiResponse.success("Translation retrieved",
                translationService.getById(id, userDetails.getUsername())));
    }

    /**
     * Get paginated translation history with optional status filter and sorting.
     * Query params: page (default 0), size (default 10), status (optional), sort (default createdAt,desc)
     */
    @GetMapping("/history")
    public ResponseEntity<ApiResponse<PageResponse<TranslationResponse>>> getHistory(
            @AuthenticationPrincipal UserDetails userDetails,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "10") int size,
            @RequestParam(required = false) TranslationStatus status,
            @RequestParam(defaultValue = "createdAt") String sortBy,
            @RequestParam(defaultValue = "desc") String sortDir) {

        Sort sort = sortDir.equalsIgnoreCase("asc")
                ? Sort.by(sortBy).ascending()
                : Sort.by(sortBy).descending();

        Pageable pageable = PageRequest.of(page, size, sort);

        return ResponseEntity.ok(ApiResponse.success(
                "Translation history retrieved",
                translationService.getHistoryForUser(userDetails.getUsername(), status, pageable)
        ));
    }

    /**
     * Retry a failed translation. Re-enqueues to RabbitMQ using the existing video in MinIO.
     */
    @PostMapping("/{id}/retry")
    public ResponseEntity<ApiResponse<TranslationResponse>> retry(
            @AuthenticationPrincipal UserDetails userDetails,
            @PathVariable Long id) {
        return ResponseEntity.ok(ApiResponse.success(
                "Translation retry submitted",
                translationService.retryTranslation(id, userDetails.getUsername())
        ));
    }

    /**
     * Delete a translation and its video from MinIO.
     */
    @DeleteMapping("/{id}")
    public ResponseEntity<ApiResponse<Void>> delete(
            @AuthenticationPrincipal UserDetails userDetails,
            @PathVariable Long id) {
        translationService.deleteTranslation(id, userDetails.getUsername());
        return ResponseEntity.ok(ApiResponse.success("Translation deleted", null));
    }
}