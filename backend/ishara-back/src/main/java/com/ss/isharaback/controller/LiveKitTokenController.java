package com.ss.isharaback.controller;

import com.ss.isharaback.dto.livekit.LiveKitTokenResponse;
import com.ss.isharaback.dto.response.ApiResponse;
import com.ss.isharaback.exception.ResourceNotFoundException;
import com.ss.isharaback.exception.UnauthorizedException;
import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.MeetingParticipant;
import com.ss.isharaback.model.User;
import com.ss.isharaback.model.enums.MeetingStatus;
import com.ss.isharaback.model.enums.WaitingRoomStatus;
import com.ss.isharaback.repository.UserRepository;
import com.ss.isharaback.service.LiveKitService;
import com.ss.isharaback.service.MeetingService;
import com.ss.isharaback.util.SecurityUtils;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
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
    private final ObjectMapper objectMapper = new ObjectMapper();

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
    public ResponseEntity<ApiResponse<LiveKitTokenResponse>> getToken(
            @RequestParam String meetingCode,
            @RequestParam(required = false) String participantName) {
        // 1. Validate the meeting exists and is in a joinable state.
        //    CREATED = instant meeting exists in DB but no one has connected to LiveKit yet
        //             (the host needs a token to trigger the room_started webhook → ACTIVE)
        //    ACTIVE  = at least one participant has connected to LiveKit
        Meeting meeting = meetingService.getMeetingByCode(meetingCode);

        if (meeting.getStatus() != MeetingStatus.ACTIVE && meeting.getStatus() != MeetingStatus.CREATED) {
            throw new IllegalStateException("Meeting is not joinable (status: " + meeting.getStatus() + ")");
        }

        // 2. Identify the authenticated user
        String email = SecurityUtils.getCurrentUsername();
        User user = userRepository.findByEmail(email)
                .orElseThrow(() -> new ResourceNotFoundException("User not found"));

        // 3. Register the user as a participant in the DB.
        //    joinMeeting handles the waiting room gate:
        //    - If waiting room enabled and user is not host → sets PENDING, returns participant
        //    - Otherwise → sets ADMITTED, returns participant
        String displayName = (participantName != null && !participantName.trim().isEmpty())
                ? participantName.trim()
                : user.getUsername();

        MeetingParticipant participant =
                meetingService.joinMeeting(meetingCode, user.getId(), displayName);

        // 4. Waiting room gate — check admission status before issuing a token
        WaitingRoomStatus admissionStatus = participant.getWaitingRoomStatus();

        if (admissionStatus == WaitingRoomStatus.PENDING) {
            // No token issued — user must wait for the host to admit them
            log.info("User {} is in waiting room for meeting {}", user.getUsername(), meetingCode);
            return ResponseEntity.ok(ApiResponse.success(
                    LiveKitTokenResponse.builder()
                            .status("WAITING")
                            .isHost(false)
                            .build()
            ));
        }

        if (admissionStatus == WaitingRoomStatus.DENIED) {
            throw new UnauthorizedException("Host has denied your entry to this meeting");
        }

        // 5. ADMITTED — generate a role-appropriate token
        boolean isHost = meeting.getHost().getId().equals(user.getId());
        String signLanguageCode = user.getPreferredSignLanguage() == null
                ? null
                : user.getPreferredSignLanguage().getCode();
        String spokenLanguageCode = user.getPreferredCaptionLanguage() == null
                ? null
                : user.getPreferredCaptionLanguage().getCode();

        String token = liveKitService.generateToken(
                meetingCode,
                String.valueOf(user.getId()),
                displayName,
                buildParticipantMetadata(signLanguageCode, spokenLanguageCode),
                isHost,
                Boolean.TRUE.equals(meeting.getSettings().getScreenShareEnabled())
        );

        log.info("Issued LiveKit {} token for user {} to join meeting {}",
                isHost ? "HOST" : "PARTICIPANT", user.getUsername(), meetingCode);

        return ResponseEntity.ok(ApiResponse.success(
                LiveKitTokenResponse.builder()
                        .token(token)
                        .url(liveKitService.getClientUrl())
                        .status("JOINED")
                        .isHost(isHost)
                        .signLanguageCode(signLanguageCode)
                        .spokenLanguageCode(spokenLanguageCode)
                        .build()
        ));
    }

    private String buildParticipantMetadata(String signLanguageCode, String spokenLanguageCode) {
        try {
            return objectMapper.writeValueAsString(new ParticipantLanguageMetadata(
                    signLanguageCode,
                    spokenLanguageCode
            ));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Failed to build LiveKit participant metadata", e);
        }
    }

    private record ParticipantLanguageMetadata(String signLanguageCode, String spokenLanguageCode) {
    }
}
