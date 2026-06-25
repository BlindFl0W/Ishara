package com.ss.isharaback.controller;

import com.ss.isharaback.dto.response.ApiResponse;
import com.ss.isharaback.dto.translation.TranslationCallback;
import com.ss.isharaback.service.TranslationCallbackService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/internal/translations")
@RequiredArgsConstructor
@Slf4j
public class TranslationCallbackController {

    private final TranslationCallbackService callbackService;

    @Value("${worker.secret}")
    private String workerSecret;

    @PostMapping("/{id}/complete")
    public ResponseEntity<ApiResponse<Void>> completeTranslation(
            @PathVariable Long id,
            @RequestHeader(value = "X-Worker-Secret", required = false) String incomingSecret,
            @RequestBody TranslationCallback callback) {

        if (incomingSecret == null || !incomingSecret.equals(workerSecret)) {
            log.warn("Unauthorized attempt to post translation callback for id={} with secret={}", id, incomingSecret);
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(ApiResponse.error("Unauthorized: invalid worker secret"));
        }

        callbackService.processCallback(id, callback);
        return ResponseEntity.ok(ApiResponse.success("Callback processed", null));
    }
}
