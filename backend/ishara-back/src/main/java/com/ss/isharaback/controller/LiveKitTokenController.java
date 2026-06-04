package com.ss.isharaback.controller;

import com.ss.isharaback.dto.livekit.LiveKitTokenResponse;
import com.ss.isharaback.dto.response.ApiResponse;
import com.ss.isharaback.exception.ResourceNotFoundException;
import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.User;
import com.ss.isharaback.model.enums.MeetingStatus;
import com.ss.isharaback.repository.UserRepository;
import com.ss.isharaback.service.LiveKitService;
import com.ss.isharaback.service.MeetingService;
import com.ss.isharaback.util.SecurityUtils;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * REST controller for providing LiveKit authentication tokens to frontend clients.
 * <p>
 * The frontend calls this endpoint before connecting to a LiveKit room.
 * The token encodes the user's identity, the room they can join, and their permissions.
 */
@RestController
@RequestMapping("/api/livekit")
@RequiredArgsConstructor
@Slf4j
@PreAuthorize("isAuthenticated()")
public class LiveKitTokenController {

    private final LiveKitService liveKitService;
    private final MeetingService meetingService;
    private final UserRepository userRepository;

    /**
     * Get a LiveKit access token for the authenticated user to join a meeting room.
     * <p>
     * Validations performed before issuing the token:
     * <ol>
     *   <li>Meeting exists</li>
     *   <li>Meeting status is ACTIVE</li>
     *   <li>Meeting is not full (participant count &lt; max allowed)</li>
     * </ol>
     *
     * @param meetingCode The unique code of the meeting to join (e.g., "ABC-DEF-GHI")
     * @return A LiveKitTokenResponse containing the signed JWT and the LiveKit WebSocket URL
     */
    @GetMapping("/token")
    public ResponseEntity<ApiResponse<LiveKitTokenResponse>> getToken(@RequestParam String meetingCode) {
        // 1. Validate the meeting exists and is ACTIVE
        Meeting meeting = meetingService.getMeetingByCode(meetingCode);

        if (meeting.getStatus() != MeetingStatus.ACTIVE) {
            throw new IllegalStateException("Meeting is not active (status: " + meeting.getStatus() + ")");
        }

        // 2. Identify the authenticated user
        String email = SecurityUtils.getCurrentUsername();
        User user = userRepository.findByEmail(email)
                .orElseThrow(() -> new ResourceNotFoundException("User not found"));

        // 3. Register the user as a participant in our DB (idempotent — skips if already joined)
        // Previously handled by STOMP joinMeeting; now done here since LiveKit manages presence.
        meetingService.joinMeeting(meetingCode, user.getId());

        // 4. Generate the token
        // Identity = User ID (string) — the frontend uses this to match participants to video tiles
        String token = liveKitService.generateToken(
                meetingCode,
                String.valueOf(user.getId()),
                user.getUsername()
        );

        log.info("Issued LiveKit token for user {} (ID: {}) to join meeting {}", 
                user.getUsername(), user.getId(), meetingCode);

        return ResponseEntity.ok(ApiResponse.success(
                new LiveKitTokenResponse(token, liveKitService.getClientUrl())
        ));
    }
}
