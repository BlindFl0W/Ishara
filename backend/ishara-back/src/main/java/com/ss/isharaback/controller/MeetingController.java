package com.ss.isharaback.controller;

import com.ss.isharaback.dto.meeting.*;
import com.ss.isharaback.dto.response.ApiResponse;
import com.ss.isharaback.dto.webrtc.ParticipantInfo;
import com.ss.isharaback.service.MeetingService;
import com.ss.isharaback.service.WebRTCSignalingService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/meetings")
@RequiredArgsConstructor
public class MeetingController {

    private final MeetingService meetingService;
    private final WebRTCSignalingService signalingService;

    /**
     * Create instant meeting
     */
    @PostMapping("/instant")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<ApiResponse<MeetingCreatedResponse>> createInstantMeeting(
            @Valid @RequestBody CreateInstantMeetingRequest request
    ) {
        MeetingCreatedResponse response = meetingService.createInstantMeeting(request);
        return ResponseEntity.ok(ApiResponse.success("Meeting created successfully", response));
    }

    /**
     * Create a scheduled meeting
     */
    @PostMapping("/scheduled")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<ApiResponse<MeetingCreatedResponse>> createScheduledMeeting(
            @Valid @RequestBody CreateScheduledMeetingRequest request
    ) {
        MeetingCreatedResponse response = meetingService.createScheduledMeeting(request);
        return ResponseEntity.ok(ApiResponse.success("Meeting scheduled successfully", response));
    }

    /**
     * Start a scheduled meeting
     */
    @PostMapping("/{meetingCode}/start")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<ApiResponse<Void>> startScheduledMeeting(
            @PathVariable String meetingCode
    ) {
        meetingService.startScheduledMeeting(meetingCode);
        return ResponseEntity.ok(ApiResponse.success("Meeting started", null));
    }

    /**
     * Get a meeting by code
     */
    @GetMapping("/{meetingCode}")
    public ResponseEntity<ApiResponse<MeetingCreatedResponse>> getMeeting(
            @PathVariable String meetingCode
    ) {
        var meeting = meetingService.getMeetingByCode(meetingCode);
        MeetingCreatedResponse response = MeetingCreatedResponse.builder()
                .meetingId(meeting.getId())
                .meetingCode(meeting.getMeetingCode())
                .title(meeting.getTitle())
                .hostName(meeting.getHost().getUsername())
                .type(meeting.getType().toString())
                .scheduledStartTime(meeting.getStartTime())
                .build();

        return ResponseEntity.ok(ApiResponse.success(response));
    }

    /**
     * Get active participants in a meeting
     */
    @GetMapping("/{meetingCode}/participants")
    public ResponseEntity<ApiResponse<List<ParticipantInfo>>> getParticipants(
            @PathVariable String meetingCode
    ) {
        List<ParticipantInfo> participants = signalingService.getParticipants(meetingCode);
        return ResponseEntity.ok(ApiResponse.success(participants));
    }

    /**
     * End meeting (host only)
     */
    @PostMapping("/{meetingCode}/end")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<ApiResponse<Void>> endMeeting(
            @PathVariable String meetingCode
    ) {
        meetingService.endMeeting(meetingCode);
        return ResponseEntity.ok(ApiResponse.success("Meeting ended successfully", null));
    }
}