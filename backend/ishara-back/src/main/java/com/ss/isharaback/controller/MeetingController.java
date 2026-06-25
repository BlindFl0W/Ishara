package com.ss.isharaback.controller;

import com.ss.isharaback.dto.meeting.*;
import com.ss.isharaback.dto.meeting.signal.ChatMessageResponse;
import com.ss.isharaback.dto.participant.MeetingParticipantResponse;
import com.ss.isharaback.dto.response.ApiResponse;
import com.ss.isharaback.service.meeting.HostModerationService;
import com.ss.isharaback.service.meeting.MeetingChatService;
import com.ss.isharaback.service.meeting.MeetingLifecycleService;
import com.ss.isharaback.service.meeting.MeetingParticipantService;
import com.ss.isharaback.service.meeting.MeetingQueryService;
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
 * <p>
 * Delegates to focused services split out of the former {@code MeetingService}:
 * lifecycle, the join/waiting-room handshake, host moderation, read queries, and chat.
 */
@RestController
@RequestMapping("/api/meetings")
@RequiredArgsConstructor
@PreAuthorize("isAuthenticated()")
public class MeetingController {

    private final MeetingLifecycleService lifecycleService;
    private final MeetingParticipantService participantService;
    private final HostModerationService moderationService;
    private final MeetingQueryService queryService;
    private final MeetingChatService chatService;

    // ── Creation ──────────────────────────────────────────────────────────────

    /**
     * Create an INSTANT meeting. Returns a LiveKit token so the host can bypass
     * the greenroom and connect directly.
     */
    @PostMapping("/instant")
    public ResponseEntity<ApiResponse<InstantMeetingCreatedResponse>> createInstantMeeting(
            @Valid @RequestBody CreateInstantMeetingRequest request) {
        InstantMeetingCreatedResponse response = lifecycleService.createInstantMeeting(request);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success("Meeting created", response));
    }

    /**
     * Create a LATER meeting. Saved to DB but not started. No token returned.
     */
    @PostMapping("/later")
    public ResponseEntity<ApiResponse<MeetingCreatedResponse>> createLaterMeeting(
            @Valid @RequestBody CreateLaterMeetingRequest request) {
        MeetingCreatedResponse response = lifecycleService.createLaterMeeting(request);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success("Meeting created", response));
    }

    /**
     * Create a SCHEDULED meeting with a planned start time. No token returned.
     */
    @PostMapping("/scheduled")
    public ResponseEntity<ApiResponse<MeetingCreatedResponse>> createScheduledMeeting(
            @Valid @RequestBody CreateScheduledMeetingRequest request) {
        MeetingCreatedResponse response = lifecycleService.createScheduledMeeting(request);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success("Scheduled meeting created", response));
    }

    // ── Lifecycle ─────────────────────────────────────────────────────────────

    /**
     * Start a READY or SCHEDULED meeting (host "Start Now" from dashboard).
     */
    @PostMapping("/{code}/start")
    public ResponseEntity<ApiResponse<KnockMeetingResponse>> startMeeting(@PathVariable String code) {
        KnockMeetingResponse response = lifecycleService.startMeeting(code);
        return ResponseEntity.ok(ApiResponse.success("Meeting started", response));
    }

    /**
     * End an ACTIVE meeting. Marks DB as ENDED and destroys the LiveKit room
     * (teardown is owned by the service).
     */
    @PostMapping("/{code}/end")
    public ResponseEntity<ApiResponse<Void>> endMeeting(@PathVariable String code) {
        lifecycleService.endMeeting(code);
        return ResponseEntity.ok(ApiResponse.success("Meeting ended", null));
    }

    /**
     * Cancel a READY or SCHEDULED meeting before it starts. Host only.
     * Shows a confirmation dialog on the frontend before this is called.
     */
    @PostMapping("/{code}/cancel")
    public ResponseEntity<ApiResponse<Void>> cancelMeeting(@PathVariable String code) {
        lifecycleService.cancelMeeting(code);
        return ResponseEntity.ok(ApiResponse.success("Meeting canceled", null));
    }

    // ── Queries ───────────────────────────────────────────────────────────────

    @GetMapping("/{code}")
    public ResponseEntity<ApiResponse<MeetingDetailResponse>> getMeeting(
            @PathVariable String code) {
        MeetingDetailResponse detail = queryService.getMeetingDetail(code);
        return ResponseEntity.ok(ApiResponse.success(detail));
    }

    @GetMapping("/{code}/participants")
    public ResponseEntity<ApiResponse<List<MeetingParticipantResponse>>> getParticipants(
            @PathVariable String code) {
        List<MeetingParticipantResponse> participants = queryService.getActiveParticipants(code);
        return ResponseEntity.ok(ApiResponse.success(participants));
    }

    @GetMapping("/{code}/chat")
    public ResponseEntity<ApiResponse<List<ChatMessageResponse>>> getChatHistory(
            @PathVariable String code) {
        List<ChatMessageResponse> chats = chatService.getMeetingChatHistory(code);
        return ResponseEntity.ok(ApiResponse.success(chats));
    }

    @GetMapping("/my")
    public ResponseEntity<ApiResponse<List<MeetingResponse>>> getMyMeetings() {
        List<MeetingResponse> meetings = queryService.getUserMeetings();
        return ResponseEntity.ok(ApiResponse.success(meetings));
    }

    // ── Join handshake ────────────────────────────────────────────────────────

    /**
     * Knock to join a meeting. Single entry point for the join handshake: validates
     * meeting state, deny cooldown, host-join-first, and the waiting-room gate, then
     * returns a {@link KnockMeetingResponse}. On WAITING, the token is later pushed
     * over the WebSocket when the host admits — no second HTTP request.
     */
    @PostMapping("/{code}/knock")
    public ResponseEntity<ApiResponse<KnockMeetingResponse>> knock(@PathVariable String code) {
        KnockMeetingResponse response = participantService.knock(code);
        return ResponseEntity.ok(ApiResponse.success(response));
    }

    /**
     * Cancel a knock (Leave from the waiting screen). Closes the caller's pending row
     * and notifies the host. Idempotent when there is no pending row.
     */
    @DeleteMapping("/{code}/knock")
    public ResponseEntity<ApiResponse<Void>> cancelKnock(@PathVariable String code) {
        participantService.cancelKnock(code);
        return ResponseEntity.ok(ApiResponse.success("Knock canceled", null));
    }

    // ── Host: Waiting Room ────────────────────────────────────────────────────

    @PostMapping("/{code}/participants/{userId}/resolve-knock")
    public ResponseEntity<ApiResponse<Void>> resolveKnock(
            @PathVariable String code,
            @PathVariable Long userId,
            @Valid @RequestBody ResolveKnockRequest request) {
        if (Boolean.TRUE.equals(request.getAdmit())) {
            participantService.admitParticipant(code, userId);
            return ResponseEntity.ok(ApiResponse.success("Participant admitted", null));
        } else {
            participantService.denyParticipant(code, userId);
            return ResponseEntity.ok(ApiResponse.success("Participant denied", null));
        }
    }

    /** Resolve the entire waiting room in one call — admit all or deny all. */
    @PostMapping("/{code}/participants/resolve-all")
    public ResponseEntity<ApiResponse<Void>> resolveAllKnocks(
            @PathVariable String code,
            @Valid @RequestBody ResolveKnockRequest request) {
        participantService.resolveAllWaiting(code, Boolean.TRUE.equals(request.getAdmit()));
        return ResponseEntity.ok(ApiResponse.success("Waiting participants resolved", null));
    }

    // ── Host: Remove & Mute ───────────────────────────────────────────────────

    @DeleteMapping("/{code}/participants/{userId}/kick")
    public ResponseEntity<ApiResponse<Void>> kickParticipant(
            @PathVariable String code,
            @PathVariable Long userId) {
        moderationService.kickParticipant(code, userId);
        return ResponseEntity.ok(ApiResponse.success("Participant removed", null));
    }

    @PostMapping("/{code}/participants/{userId}/mute")
    public ResponseEntity<ApiResponse<Void>> muteParticipant(
            @PathVariable String code,
            @PathVariable Long userId,
            @Valid @RequestBody MuteParticipantRequest request) {
        moderationService.muteParticipant(code, userId, request.getTrackSid(), request.getMuted());
        return ResponseEntity.ok(ApiResponse.success(
                request.getMuted() ? "Track muted" : "Track unmuted", null));
    }

    @PutMapping("/{code}/metadata")
    public ResponseEntity<ApiResponse<Void>> updateRoomMetadata(
            @PathVariable String code,
            @Valid @RequestBody RoomMetadataUpdateRequest request) {
        moderationService.updateRoomMetadata(code, request.getMetadata());
        return ResponseEntity.ok(ApiResponse.success("Room metadata updated", null));
    }

    /** Switch the meeting's access policy. Switching to OPEN auto-admits everyone waiting. */
    @PutMapping("/{code}/access-type")
    public ResponseEntity<ApiResponse<Void>> updateAccessType(
            @PathVariable String code,
            @Valid @RequestBody AccessTypeUpdateRequest request) {
        moderationService.setAccessType(code, request.getAccessType());
        return ResponseEntity.ok(ApiResponse.success("Access type updated", null));
    }
}
