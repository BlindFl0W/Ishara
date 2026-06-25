package com.ss.isharaback.controller;

import com.ss.isharaback.dto.response.ApiResponse;
import com.ss.isharaback.dto.response.PageResponse;
import com.ss.isharaback.dto.translation.InitUploadRequest;
import com.ss.isharaback.dto.translation.InitUploadResponse;
import com.ss.isharaback.dto.translation.TranslationResponse;
import com.ss.isharaback.model.enums.TranslationStatus;
import com.ss.isharaback.service.translation.TranslationLifecycleService;
import com.ss.isharaback.service.translation.TranslationQueryService;
import com.ss.isharaback.service.translation.TranslationUploadService;
import com.ss.isharaback.service.translation.TextToSpeechService;
import com.ss.isharaback.dto.translation.TtsRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/translations")
@RequiredArgsConstructor
public class VideoTranslationController {

    private final TranslationUploadService uploadService;
    private final TranslationLifecycleService lifecycleService;
    private final TranslationQueryService queryService;
    private final TextToSpeechService ttsService;

    /**
     * Step 1 of the direct-upload flow: validate metadata and reserve a translation, returning a
     * presigned URL the browser PUTs the video to directly (MinIO), bypassing the backend.
     */
    @PostMapping("/init")
    public ResponseEntity<ApiResponse<InitUploadResponse>> initUpload(
            @AuthenticationPrincipal UserDetails userDetails,
            @Valid @RequestBody InitUploadRequest request) {
        return ResponseEntity.ok(ApiResponse.success("Upload initialized",
                uploadService.initUpload(request, userDetails.getUsername())));
    }

    /**
     * Step 2 of the direct-upload flow: confirm the browser finished uploading, then enqueue the
     * job. Returns the translation with QUEUED status; the client subscribes over WebSocket for
     * status updates.
     */
    @PostMapping("/{id}/commit")
    public ResponseEntity<ApiResponse<TranslationResponse>> commitUpload(
            @AuthenticationPrincipal UserDetails userDetails,
            @PathVariable Long id) {
        return ResponseEntity.ok(ApiResponse.success("Upload committed",
                uploadService.commitUpload(id, userDetails.getUsername())));
    }

    /**
     * Poll translation status by ID.
     */
    @GetMapping("/{id}")
    public ResponseEntity<ApiResponse<TranslationResponse>> getById(
            @AuthenticationPrincipal UserDetails userDetails,
            @PathVariable Long id) {
        return ResponseEntity.ok(ApiResponse.success("Translation retrieved",
                queryService.getById(id, userDetails.getUsername())));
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
                queryService.getHistoryForUser(userDetails.getUsername(), status, pageable)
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
                lifecycleService.retryTranslation(id, userDetails.getUsername())
        ));
    }

    /**
     * Cancel an in-progress translation.
     */
    @PostMapping("/{id}/cancel")
    public ResponseEntity<ApiResponse<TranslationResponse>> cancel(
            @AuthenticationPrincipal UserDetails userDetails,
            @PathVariable Long id) {
        return ResponseEntity.ok(ApiResponse.success(
                "Translation cancelled",
                lifecycleService.cancelTranslation(id, userDetails.getUsername())
        ));
    }

    /**
     * Delete a translation and its video from MinIO.
     */
    @DeleteMapping("/{id}")
    public ResponseEntity<ApiResponse<Void>> delete(
            @AuthenticationPrincipal UserDetails userDetails,
            @PathVariable Long id) {
        lifecycleService.deleteTranslation(id, userDetails.getUsername());
        return ResponseEntity.ok(ApiResponse.success("Translation deleted", null));
    }

    /**
     * Synthesize speech for a translated text using Google Cloud TTS.
     */
    @PostMapping("/tts")
    public ResponseEntity<ApiResponse<String>> synthesizeSpeech(
            @AuthenticationPrincipal UserDetails userDetails,
            @Valid @RequestBody TtsRequest request) {
        return ResponseEntity.ok(ApiResponse.success(
                "Speech synthesized",
                ttsService.synthesizeSpeech(request.getText(), request.getLanguageCode())
        ));
    }
}