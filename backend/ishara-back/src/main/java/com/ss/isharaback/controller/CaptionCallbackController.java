package com.ss.isharaback.controller;

import com.ss.isharaback.dto.caption.CaptionCallbackRequest;
import com.ss.isharaback.dto.caption.SignTranslationCallbackRequest;
import com.ss.isharaback.service.meeting.CaptionService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;

/**
 * Service-to-service callback for the caption agent to persist finalized utterances.
 * <p>
 * Lives under {@code /internal/**}, which is permitted at the Spring Security layer because there
 * is no user JWT on these calls — instead each request must carry a shared {@code X-Worker-Secret}
 * matching {@code worker.secret}. Anything else gets a 401.
 */
@RestController
@RequestMapping("/internal/meetings")
@RequiredArgsConstructor
@Slf4j
public class CaptionCallbackController {

    private final CaptionService captionService;

    @Value("${worker.secret}")
    private String workerSecret;

    @PostMapping("/{code}/captions")
    public ResponseEntity<Void> recordCaptions(
            @PathVariable String code,
            @RequestHeader(value = "X-Worker-Secret", required = false) String secret,
            @RequestBody List<CaptionCallbackRequest> utterances) {
        if (!secretMatches(secret)) {
            log.warn("Rejected caption callback for meeting {}: bad worker secret", code);
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        captionService.record(code, utterances);
        return ResponseEntity.ok().build();
    }

    @PostMapping("/{code}/sign-translations")
    public ResponseEntity<Void> recordSignTranslations(
            @PathVariable String code,
            @RequestHeader(value = "X-Worker-Secret", required = false) String secret,
            @RequestBody List<SignTranslationCallbackRequest> results) {
        if (!secretMatches(secret)) {
            log.warn("Rejected sign-translation callback for meeting {}: bad worker secret", code);
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        captionService.recordSignTranslations(code, results);
        return ResponseEntity.ok().build();
    }

    /** Constant-time comparison so the endpoint does not leak the secret via timing. */
    private boolean secretMatches(String provided) {
        if (workerSecret == null || workerSecret.isBlank() || provided == null) {
            return false;
        }
        return MessageDigest.isEqual(
                workerSecret.getBytes(StandardCharsets.UTF_8),
                provided.getBytes(StandardCharsets.UTF_8));
    }
}
