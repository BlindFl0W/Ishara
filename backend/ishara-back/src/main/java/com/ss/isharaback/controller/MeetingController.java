package com.ss.isharaback.controller;

import com.ss.isharaback.dto.meeting.*;
import com.ss.isharaback.dto.meeting.signal.ChatMessageResponse;
import com.ss.isharaback.dto.meeting.signal.IceServerConfig;
import com.ss.isharaback.dto.participant.MeetingParticipantResponse;
import com.ss.isharaback.dto.response.ApiResponse;
import com.ss.isharaback.service.MeetingService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.ArrayList;
import java.util.List;

/**
 * REST controller for meeting lifecycle management.
 * Real-time signaling (STOMP) is handled by {@link MeetingSignalingController}.
 */
@RestController
@RequestMapping("/api/meetings")
@RequiredArgsConstructor
@PreAuthorize("isAuthenticated()")
public class MeetingController {

    private final MeetingService meetingService;

    @Value("${meeting.ice-servers.stun-urls:stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302}")
    private String stunUrls;

    // ── Creation ──────────────────────────────────────────────────────────────

    @PostMapping("/instant")
    public ResponseEntity<ApiResponse<MeetingCreatedResponse>> createInstantMeeting(
            @Valid @RequestBody CreateInstantMeetingRequest request) {
        MeetingCreatedResponse response = meetingService.createInstantMeeting(request);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success("Meeting created", response));
    }

    @PostMapping("/scheduled")
    public ResponseEntity<ApiResponse<MeetingCreatedResponse>> createScheduledMeeting(
            @Valid @RequestBody CreateScheduledMeetingRequest request) {
        MeetingCreatedResponse response = meetingService.createScheduledMeeting(request);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success("Scheduled meeting created", response));
    }

    // ── Lifecycle ─────────────────────────────────────────────────────────────

    @PostMapping("/{code}/start")
    public ResponseEntity<ApiResponse<Void>> startMeeting(@PathVariable String code) {
        meetingService.startScheduledMeeting(code);
        return ResponseEntity.ok(ApiResponse.success("Meeting started", null));
    }

    @PostMapping("/{code}/end")
    public ResponseEntity<ApiResponse<Void>> endMeeting(@PathVariable String code) {
        meetingService.endMeeting(code);
        return ResponseEntity.ok(ApiResponse.success("Meeting ended", null));
    }

    // ── Queries ───────────────────────────────────────────────────────────────

    @GetMapping("/{code}")
    public ResponseEntity<ApiResponse<MeetingDetailResponse>> getMeeting(
            @PathVariable String code) {
        MeetingDetailResponse detail = meetingService.getMeetingDetail(code);
        return ResponseEntity.ok(ApiResponse.success(detail));
    }

    @GetMapping("/{code}/participants")
    public ResponseEntity<ApiResponse<List<MeetingParticipantResponse>>> getParticipants(
            @PathVariable String code) {
        List<MeetingParticipantResponse> participants = meetingService.getActiveParticipants(code);
        return ResponseEntity.ok(ApiResponse.success(participants));
    }

    @GetMapping("/{code}/chat")
    public ResponseEntity<ApiResponse<List<ChatMessageResponse>>> getChatHistory(
            @PathVariable String code) {
        List<ChatMessageResponse> chats = meetingService.getMeetingChatHistory(code);
        return ResponseEntity.ok(ApiResponse.success(chats));
    }

    @GetMapping("/my")
    public ResponseEntity<ApiResponse<List<MeetingResponse>>> getMyMeetings() {
        List<MeetingResponse> meetings = meetingService.getUserMeetings();
        return ResponseEntity.ok(ApiResponse.success(meetings));
    }

    // ── WebRTC Support ────────────────────────────────────────────────────────

    /**
     * Returns ICE server configuration to the client.
     * Centralized here so TURN credentials can be rotated without a frontend
     * deploy.
     */
    @GetMapping("/ice-servers")
    public ResponseEntity<ApiResponse<List<IceServerConfig>>> getIceServers() {
        List<IceServerConfig> servers = new ArrayList<>();
        // Add Google public STUN servers (free, no credentials needed)
        for (String url : stunUrls.split(",")) {
            servers.add(IceServerConfig.builder()
                    .urls(url.trim())
                    .build());
        }
        return ResponseEntity.ok(ApiResponse.success(servers));
    }
}
