package com.ss.isharaback.controller;

import com.ss.isharaback.dto.summary.SummaryCallbackRequest;
import com.ss.isharaback.service.summary.SummaryCallbackService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/**
 * Service-to-service callback for the summary worker to report a finished (or failed) summary.
 * Lives under {@code /internal/**} and is guarded by the shared {@code X-Worker-Secret} header,
 * mirroring {@link CaptionCallbackController}.
 */
@RestController
@RequestMapping("/internal/meetings")
@RequiredArgsConstructor
@Slf4j
public class SummaryCallbackController {

    private final SummaryCallbackService summaryCallbackService;

    @Value("${worker.secret}")
    private String workerSecret;

    @PostMapping("/{code}/summary")
    public ResponseEntity<Void> recordSummary(
            @PathVariable String code,
            @RequestHeader(value = "X-Worker-Secret", required = false) String secret,
            @RequestBody SummaryCallbackRequest request) {
        if (!secretMatches(secret)) {
            log.warn("Rejected summary callback for meeting {}: bad worker secret", code);
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        summaryCallbackService.handleResult(code, request);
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
