package com.ss.isharaback.controller;

import com.ss.isharaback.dto.response.ApiResponse;
import com.ss.isharaback.dto.summary.SummaryEnableRequest;
import com.ss.isharaback.dto.summary.SummaryResponse;
import com.ss.isharaback.service.summary.SummaryService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

/**
 * Host control of meeting summarization and the attendee read of a finished summary.
 * Host-only authorization and attendee scoping are enforced in {@link SummaryService}.
 */
@RestController
@RequestMapping("/api/meetings/{code}/summary")
@RequiredArgsConstructor
@PreAuthorize("isAuthenticated()")
public class SummaryController {

    private final SummaryService summaryService;

    /** Host enables summarization (picks AR/EN). Pins transcription on for the whole meeting. */
    @PutMapping("/enable")
    public ResponseEntity<ApiResponse<Void>> enable(
            @PathVariable String code,
            @Valid @RequestBody SummaryEnableRequest request) {
        summaryService.enableSummary(code, request.getLanguage());
        return ResponseEntity.ok(ApiResponse.success("Summary enabled", null));
    }

    /** Host disables summarization mid-meeting. */
    @PutMapping("/disable")
    public ResponseEntity<ApiResponse<Void>> disable(@PathVariable String code) {
        summaryService.disableSummary(code);
        return ResponseEntity.ok(ApiResponse.success("Summary disabled", null));
    }

    /** Fetch the meeting's summary (status while pending, text when ready). Host + attendees only. */
    @GetMapping
    public ResponseEntity<ApiResponse<SummaryResponse>> getSummary(@PathVariable String code) {
        SummaryResponse response = summaryService.getSummary(code);
        return ResponseEntity.ok(ApiResponse.success(response));
    }
}
