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
import com.ss.isharaback.repository.MeetingParticipantRepository;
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
 * REST controller for providing LiveKit authentication tokens to frontend
 * clients.
 * <p>
 * The frontend calls this endpoint before connecting to a LiveKit room.
 * The token encodes the user's identity, the room they can join, and their
 * permissions.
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
        private final MeetingParticipantRepository participantRepository;
        private final ObjectMapper objectMapper = new ObjectMapper();

        /**
         * Get a LiveKit access token for the authenticated user to join a meeting room.
         * <p>
         * Validations performed before issuing the token:
         * <ol>
         * <li>Meeting exists and is READY or ACTIVE</li>
         * <li>If host-join-first is set and host has not yet connected, return WAITING
         * status</li>
         * <li>Participant is registered in DB (waiting room gate applied)</li>
         * </ol>
         *
         * @param meetingCode The unique code of the meeting (e.g., "ABC-DEF-GHI")
         * @return A LiveKitTokenResponse with the signed JWT and LiveKit WebSocket URL,
         *         or a WAITING response if the host has not joined yet.
         */
        @GetMapping("/token")
        public ResponseEntity<ApiResponse<LiveKitTokenResponse>> getToken(
                        @RequestParam String meetingCode) {

                // 1. Validate the meeting exists and is in a joinable state.
                // READY = meeting exists in DB but no one has connected to LiveKit yet
                // ACTIVE = at least one participant has connected (room_started webhook fired)
                Meeting meeting = meetingService.getMeetingByCode(meetingCode);

                if (meeting.getStatus() != MeetingStatus.ACTIVE && meeting.getStatus() != MeetingStatus.READY) {
                        throw new UnauthorizedException("Meeting is not currently joinable");
                }

                // 2. Identify the authenticated user
                String email = SecurityUtils.getCurrentUsername();
                User user = userRepository.findByEmail(email)
                                .orElseThrow(() -> new ResourceNotFoundException("User not found"));

                boolean isHost = meeting.getHost().getId().equals(user.getId());

                // 3. Host-join-first enforcement (backend-side).
                // If the host has not yet joined AND the current user is not the host → return
                // WAITING.
                // The host's presence is determined by whether they have an active participant
                // record.
                if (!isHost) {
                        boolean hostHasJoined = participantRepository
                                        .findActiveParticipant(meeting, meeting.getHost())
                                        .isPresent();

                        // We check room metadata for hostJoinFirst flag; however since room metadata
                        // is only available once the room is ACTIVE, we rely on a simpler heuristic:
                        // if the meeting is READY (not yet ACTIVE), the host has not connected to
                        // LiveKit
                        // yet, so non-host participants must wait.
                        if (meeting.getStatus() == MeetingStatus.READY && !hostHasJoined) {
                                log.info("User {} is waiting for host to start meeting {}", user.getName(),
                                                meetingCode);
                                return ResponseEntity.ok(ApiResponse.success(
                                                LiveKitTokenResponse.builder()
                                                                .status("WAITING_FOR_HOST")
                                                                .isHost(false)
                                                                .build()));
                        }
                }

                // 4. Register the user as a participant in the DB.
                // joinMeeting handles the waiting room gate.
                MeetingParticipant participant = meetingService.joinMeeting(meetingCode, user.getId());

                // 5. Waiting room gate — check admission status before issuing a token
                WaitingRoomStatus admissionStatus = participant.getWaitingRoomStatus();

                if (admissionStatus == WaitingRoomStatus.PENDING) {
                        log.info("User {} is in waiting room for meeting {}", user.getName(), meetingCode);
                        return ResponseEntity.ok(ApiResponse.success(
                                        LiveKitTokenResponse.builder()
                                                        .status("WAITING")
                                                        .isHost(false)
                                                        .build()));
                }

                if (admissionStatus == WaitingRoomStatus.DENIED) {
                        throw new UnauthorizedException("Host has denied your entry to this meeting");
                }

                // 6. ADMITTED — generate a role-appropriate token.
                // Screen share is always allowed at the token level; the host moderates it
                // at runtime via room metadata (screenShareEnabled toggle).
                String signLanguageCode = user.getPreferredSignLanguage() == null
                                ? null
                                : user.getPreferredSignLanguage().getCode();
                String captionLanguageCode = user.getPreferredCaptionLanguage() == null
                                ? null
                                : user.getPreferredCaptionLanguage().getCode();

                String token = liveKitService.generateToken(
                                meetingCode,
                                String.valueOf(user.getId()),
                                user.getName(),
                                buildParticipantMetadata(signLanguageCode, captionLanguageCode),
                                isHost,
                                true // screen share always permitted at token level; room metadata governs runtime
                );

                log.info("Issued LiveKit {} token for user {} to join meeting {}",
                                isHost ? "HOST" : "PARTICIPANT", user.getName(), meetingCode);

                return ResponseEntity.ok(ApiResponse.success(
                                LiveKitTokenResponse.builder()
                                                .token(token)
                                                .url(liveKitService.getClientUrl())
                                                .status("JOINED")
                                                .isHost(isHost)
                                                .signLanguageCode(signLanguageCode)
                                                .captionLanguageCode(captionLanguageCode)
                                                .build()));
        }

        private String buildParticipantMetadata(String signLanguageCode, String captionLanguageCode) {
                try {
                        return objectMapper.writeValueAsString(new ParticipantLanguageMetadata(
                                        signLanguageCode,
                                        captionLanguageCode));
                } catch (JsonProcessingException e) {
                        throw new IllegalStateException("Failed to build LiveKit participant metadata", e);
                }
        }

        private record ParticipantLanguageMetadata(String signLanguageCode, String captionLanguageCode) {
        }
}
