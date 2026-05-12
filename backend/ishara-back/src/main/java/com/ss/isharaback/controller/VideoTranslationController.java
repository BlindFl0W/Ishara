package com.ss.isharaback.controller;

import com.ss.isharaback.dto.response.ApiResponse;
import com.ss.isharaback.dto.translation.TranslationRequest;
import com.ss.isharaback.dto.translation.TranslationResponse;
import com.ss.isharaback.service.VideoTranslationService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;

@RestController
@RequestMapping("/api/translations")
@RequiredArgsConstructor
public class VideoTranslationController {

    private final VideoTranslationService translationService;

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

        return ResponseEntity.ok(ApiResponse.success("Translation completed", translationService.translate(request)));
    }

    @GetMapping("/history")
    public ResponseEntity<ApiResponse<List<TranslationResponse>>> getHistory(
            @AuthenticationPrincipal UserDetails userDetails) {
        return ResponseEntity.ok(ApiResponse.success("Translation history retrieved", translationService.getHistoryForUser(userDetails.getUsername())));
    }

    @GetMapping("/{id}")
    public ResponseEntity<ApiResponse<TranslationResponse>> getById(@PathVariable Long id) {
        return ResponseEntity.ok(ApiResponse.success("Translation retrieved", translationService.getById(id)));
    }
}