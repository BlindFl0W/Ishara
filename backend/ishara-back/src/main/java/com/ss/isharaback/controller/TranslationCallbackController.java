package com.ss.isharaback.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.ss.isharaback.dto.response.ApiResponse;
import com.ss.isharaback.dto.translation.StageCallback;
import com.ss.isharaback.dto.translation.TranslationCallback;
import com.ss.isharaback.service.translation.TranslationCallbackService;
import com.ss.isharaback.util.WebhookSignature;
import jakarta.annotation.PostConstruct;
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
    private final ObjectMapper objectMapper;

    @Value("${worker.secret}")
    private String workerSecret;

    @Value("${worker.signature.max-skew-seconds:300}")
    private long maxSkewSeconds;

    @PostConstruct
    void validateSecret() {
        if (workerSecret == null || workerSecret.isBlank() || "change_me".equals(workerSecret)) {
            throw new IllegalStateException(
                    "worker.secret (WORKER_SECRET) must be set to a non-default value — internal webhooks cannot be verified");
        }
    }

    /**
     * Result callback from the AI worker. Authenticated by an HMAC signature over the raw body
     * ({@code X-Signature} + {@code X-Timestamp}), not a static shared header — so the body is read
     * as a raw string, verified, and only then deserialized. Idempotent: a duplicate delivery for an
     * already-finalized translation is a no-op.
     */
    @PostMapping("/{id}/complete")
    public ResponseEntity<ApiResponse<Void>> completeTranslation(
            @PathVariable Long id,
            @RequestHeader(value = "X-Timestamp", required = false) String timestamp,
            @RequestHeader(value = "X-Signature", required = false) String signature,
            @RequestBody String rawBody) {

        if (verified(id, timestamp, signature, rawBody)) {
            return forbidden();
        }

        final TranslationCallback callback;
        try {
            callback = objectMapper.readValue(rawBody, TranslationCallback.class);
        } catch (Exception e) {
            log.warn("Malformed translation callback body for id={}: {}", id, e.getMessage());
            return ResponseEntity.badRequest().body(ApiResponse.error("Malformed callback body"));
        }

        callbackService.processCallback(id, callback);
        return ResponseEntity.ok(ApiResponse.success("Callback processed", null));
    }

    /**
     * Best-effort progress ping from the worker (EXTRACTING / RECOGNIZING / TRANSLATING). Same
     * signature scheme as the result callback; updates only the displayed stage.
     */
    @PostMapping("/{id}/stage")
    public ResponseEntity<ApiResponse<Void>> reportStage(
            @PathVariable Long id,
            @RequestHeader(value = "X-Timestamp", required = false) String timestamp,
            @RequestHeader(value = "X-Signature", required = false) String signature,
            @RequestBody String rawBody) {

        if (verified(id, timestamp, signature, rawBody)) {
            return forbidden();
        }

        final StageCallback stage;
        try {
            stage = objectMapper.readValue(rawBody, StageCallback.class);
        } catch (Exception e) {
            log.warn("Malformed stage body for id={}: {}", id, e.getMessage());
            return ResponseEntity.badRequest().body(ApiResponse.error("Malformed stage body"));
        }

        callbackService.recordStage(id, stage.getStage());
        return ResponseEntity.ok(ApiResponse.success("Stage recorded", null));
    }

    private boolean verified(Long id, String timestamp, String signature, String rawBody) {
        boolean ok = WebhookSignature.isValid(workerSecret, timestamp, rawBody, signature, maxSkewSeconds);
        if (!ok) {
            log.warn("Rejected internal callback for id={}: invalid or missing signature", id);
        }
        return !ok;
    }

    private ResponseEntity<ApiResponse<Void>> forbidden() {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(ApiResponse.error("Unauthorized: invalid webhook signature"));
    }
}
