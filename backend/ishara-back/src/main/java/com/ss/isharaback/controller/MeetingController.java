package com.ss.isharaback.controller;

import com.ss.isharaback.dto.meeting.*;
import com.ss.isharaback.dto.meeting.signal.ChatMessageResponse;
import com.ss.isharaback.dto.participant.MeetingParticipantResponse;
import com.ss.isharaback.dto.response.ApiResponse;
import com.ss.isharaback.service.LiveKitService;
import com.ss.isharaback.service.MeetingService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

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
    private final LiveKitService liveKitService;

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
        // 1. DB: mark meeting as ENDED, close all participant sessions
        meetingService.endMeeting(code);
        // 2. LiveKit: force-disconnect all participants from the SFU room
        liveKitService.endRoom(code);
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
}
