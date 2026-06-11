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

    /**
     * Create an INSTANT meeting. Returns a LiveKit token so the host can bypass
     * the greenroom and connect directly.
     */
    @PostMapping("/instant")
    public ResponseEntity<ApiResponse<InstantMeetingCreatedResponse>> createInstantMeeting(
            @Valid @RequestBody CreateInstantMeetingRequest request) {
        InstantMeetingCreatedResponse response = meetingService.createInstantMeeting(request);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success("Meeting created", response));
    }

    /**
     * Create a LATER meeting. Saved to DB but not started. No token returned.
     */
    @PostMapping("/later")
    public ResponseEntity<ApiResponse<MeetingCreatedResponse>> createLaterMeeting(
            @Valid @RequestBody CreateLaterMeetingRequest request) {
        MeetingCreatedResponse response = meetingService.createLaterMeeting(request);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success("Meeting created", response));
    }

    /**
     * Create a SCHEDULED meeting with a planned start time. No token returned.
     */
    @PostMapping("/scheduled")
    public ResponseEntity<ApiResponse<MeetingCreatedResponse>> createScheduledMeeting(
            @Valid @RequestBody CreateScheduledMeetingRequest request) {
        MeetingCreatedResponse response = meetingService.createScheduledMeeting(request);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success("Scheduled meeting created", response));
    }

    // ── Lifecycle ─────────────────────────────────────────────────────────────

    /**
     * Start a READY or SCHEDULED meeting (host "Start Now" from dashboard).
     */
    @PostMapping("/{code}/start")
    public ResponseEntity<ApiResponse<Void>> startMeeting(@PathVariable String code) {
        meetingService.startScheduledMeeting(code);
        return ResponseEntity.ok(ApiResponse.success("Meeting started", null));
    }

    /**
     * End a ACTIVE meeting. Marks DB as ENDED and destroys the LiveKit room.
     */
    @PostMapping("/{code}/end")
    public ResponseEntity<ApiResponse<Void>> endMeeting(@PathVariable String code) {
        meetingService.endMeeting(code);
        liveKitService.endRoom(code);
        return ResponseEntity.ok(ApiResponse.success("Meeting ended", null));
    }

    /**
     * Cancel a READY or SCHEDULED meeting before it starts. Host only.
     * Shows a confirmation dialog on the frontend before this is called.
     */
    @PostMapping("/{code}/cancel")
    public ResponseEntity<ApiResponse<Void>> cancelMeeting(@PathVariable String code) {
        meetingService.cancelMeeting(code);
        return ResponseEntity.ok(ApiResponse.success("Meeting canceled", null));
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

    // ── Host: Waiting Room ────────────────────────────────────────────────────

    @PostMapping("/{code}/participants/{userId}/admit")
    public ResponseEntity<ApiResponse<Void>> admitOrDenyParticipant(
            @PathVariable String code,
            @PathVariable Long userId,
            @Valid @RequestBody AdmitParticipantRequest request) {
        if (Boolean.TRUE.equals(request.getAdmit())) {
            meetingService.admitParticipant(code, userId);
            return ResponseEntity.ok(ApiResponse.success("Participant admitted", null));
        } else {
            meetingService.denyParticipant(code, userId);
            return ResponseEntity.ok(ApiResponse.success("Participant denied", null));
        }
    }

    // ── Host: Remove & Mute ───────────────────────────────────────────────────

    @DeleteMapping("/{code}/participants/{userId}/kick")
    public ResponseEntity<ApiResponse<Void>> kickParticipant(
            @PathVariable String code,
            @PathVariable Long userId) {
        meetingService.kickParticipant(code, userId);
        return ResponseEntity.ok(ApiResponse.success("Participant removed", null));
    }

    @PostMapping("/{code}/participants/{userId}/mute")
    public ResponseEntity<ApiResponse<Void>> muteParticipant(
            @PathVariable String code,
            @PathVariable Long userId,
            @Valid @RequestBody MuteParticipantRequest request) {
        meetingService.muteParticipant(code, userId, request.getTrackSid(), request.getMuted());
        return ResponseEntity.ok(ApiResponse.success(
                request.getMuted() ? "Track muted" : "Track unmuted", null));
    }

    // ── Host: Spotlight ───────────────────────────────────────────────────────

    @PutMapping("/{code}/spotlight/{identity}")
    public ResponseEntity<ApiResponse<Void>> setSpotlight(
            @PathVariable String code,
            @PathVariable String identity) {
        meetingService.setSpotlight(code, identity);
        return ResponseEntity.ok(ApiResponse.success("Spotlight set", null));
    }

    @DeleteMapping("/{code}/spotlight")
    public ResponseEntity<ApiResponse<Void>> clearSpotlight(@PathVariable String code) {
        meetingService.clearSpotlight(code);
        return ResponseEntity.ok(ApiResponse.success("Spotlight cleared", null));
    }

    @PutMapping("/{code}/metadata")
    public ResponseEntity<ApiResponse<Void>> updateRoomMetadata(
            @PathVariable String code,
            @Valid @RequestBody RoomMetadataUpdateRequest request) {
        meetingService.updateRoomMetadata(code, request.getMetadata());
        return ResponseEntity.ok(ApiResponse.success("Room metadata updated", null));
    }
}
