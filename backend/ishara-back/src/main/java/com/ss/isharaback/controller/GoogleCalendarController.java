package com.ss.isharaback.controller;

import com.ss.isharaback.dto.integration.GoogleCalendarConnectRequest;
import com.ss.isharaback.dto.integration.GoogleCalendarStatusResponse;
import com.ss.isharaback.dto.response.ApiResponse;
import com.ss.isharaback.service.GoogleCalendarService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

/**
 * REST endpoints for the per-user Google Calendar OAuth integration.
 * All methods require the user to be authenticated.
 */
@RestController
@RequestMapping("/api/integrations/google-calendar")
@RequiredArgsConstructor
@PreAuthorize("isAuthenticated()")
public class GoogleCalendarController {

    private final GoogleCalendarService googleCalendarService;

    /** Returns whether the current user has a stored Google Calendar refresh token. */
    @GetMapping("/status")
    public ResponseEntity<ApiResponse<GoogleCalendarStatusResponse>> status() {
        return ResponseEntity.ok(ApiResponse.success(
                new GoogleCalendarStatusResponse(googleCalendarService.isConnected())));
    }

    /**
     * Exchange a one-time OAuth auth code (obtained via the @react-oauth/google popup) for a
     * refresh token and persist it for the current user.
     */
    @PostMapping("/connect")
    public ResponseEntity<ApiResponse<GoogleCalendarStatusResponse>> connect(
            @Valid @RequestBody GoogleCalendarConnectRequest request) {
        googleCalendarService.connect(request.getCode());
        return ResponseEntity.ok(ApiResponse.success("Google Calendar connected",
                new GoogleCalendarStatusResponse(true)));
    }

    /** Remove the current user's stored Google Calendar refresh token. */
    @DeleteMapping
    public ResponseEntity<ApiResponse<Void>> disconnect() {
        googleCalendarService.disconnect();
        return ResponseEntity.ok(ApiResponse.success("Google Calendar disconnected", null));
    }
}
