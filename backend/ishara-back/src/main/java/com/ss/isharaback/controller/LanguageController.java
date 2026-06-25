package com.ss.isharaback.controller;

import com.ss.isharaback.dto.language.LanguageDto;
import com.ss.isharaback.dto.response.ApiResponse;
import com.ss.isharaback.service.LanguageService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/languages")
@RequiredArgsConstructor
public class LanguageController {

    private final LanguageService languageService;

    @GetMapping
    public ResponseEntity<ApiResponse<List<LanguageDto>>> getAllLanguages() {
        List<LanguageDto> languages = languageService.getAllLanguages();
        return ResponseEntity.ok(ApiResponse.success(languages));
    }

    @GetMapping("/sign")
    public ResponseEntity<ApiResponse<List<LanguageDto>>> getSignLanguages() {
        List<LanguageDto> languages = languageService.getSignLanguages();
        return ResponseEntity.ok(ApiResponse.success(languages));
    }

    @GetMapping("/caption")
    public ResponseEntity<ApiResponse<List<LanguageDto>>> getCaptionLanguages() {
        List<LanguageDto> languages = languageService.getCaptionLanguages();
        return ResponseEntity.ok(ApiResponse.success(languages));
    }

    @GetMapping("/translation")
    public ResponseEntity<ApiResponse<List<LanguageDto>>> getTranslationLanguages() {
        List<LanguageDto> languages = languageService.getTranslationLanguages();
        return ResponseEntity.ok(ApiResponse.success(languages));
    }

    @GetMapping("/{code}")
    public ResponseEntity<ApiResponse<LanguageDto>> getLanguage(@PathVariable String code) {
        LanguageDto language = languageService.getLanguage(code);
        return ResponseEntity.ok(ApiResponse.success(language));
    }
}