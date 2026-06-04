package com.ss.isharaback.controller;

import com.ss.isharaback.mapper.MeetingMapper;
import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.MeetingParticipant;
import com.ss.isharaback.model.enums.MeetingEventType;
import com.ss.isharaback.model.enums.MeetingStatus;
import com.ss.isharaback.service.MeetingService;
import io.livekit.server.WebhookReceiver;
import livekit.LivekitWebhook.WebhookEvent;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/**
 * Controller to receive and process webhook events from the LiveKit server.
 * <p>
 * LiveKit fires HTTP POST requests to this endpoint when participants join/leave
 * or when a room is finished. This keeps our PostgreSQL database in sync with
 * the live state of the SFU.
 * <p>
 * <b>Security:</b> This endpoint does NOT use Spring Security's JWT auth.
 * Instead, LiveKit signs each webhook with our API secret, and the
 * {@link WebhookReceiver} validates the signature. The endpoint must be
 * permitted in {@link com.ss.isharaback.config.SecurityConfig}.
 */
@RestController
@RequestMapping("/api/livekit")
@RequiredArgsConstructor
@Slf4j
public class LiveKitWebhookController {

    private final WebhookReceiver webhookReceiver;
    private final MeetingService meetingService;
    private final MeetingSignalingController signalingController;
    private final MeetingMapper meetingMapper;

    /**
     * Receives LiveKit webhook events.
     * <p>
     * LiveKit sends webhooks with Content-Type: application/webhook+json.
     * We consume the body as a raw String so the SDK can validate the signature.
     *
     * @param authHeader The Authorization header containing the LiveKit-signed JWT
     * @param body       The raw JSON request body
     * @return 200 OK to acknowledge receipt (LiveKit retries on non-2xx)
     */
    @PostMapping(value = "/webhook", consumes = "application/webhook+json")
    public ResponseEntity<String> receiveWebhook(
            @RequestHeader("Authorization") String authHeader,
            @RequestBody String body) {

        // 1. Validate the signature — reject spoofed requests
        WebhookEvent event;
        try {
            event = webhookReceiver.receive(body, authHeader);
        } catch (Exception e) {
            log.warn("LiveKit webhook signature validation failed: {}", e.getMessage());
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body("Invalid webhook signature");
        }

        // 2. Process the event
        String eventName = event.getEvent();
        log.debug("Received LiveKit webhook: {}", eventName);

        if (event.getRoom() == null) {
            return ResponseEntity.ok("Ignored (no room data)");
        }

        String meetingCode = event.getRoom().getName();

        try {
            switch (eventName) {
                case "participant_joined" -> handleParticipantJoined(meetingCode, event);
                case "participant_left"   -> handleParticipantLeft(meetingCode, event);
                case "room_finished"      -> handleRoomFinished(meetingCode);
                default -> log.trace("Ignoring LiveKit event: {}", eventName);
            }
        } catch (Exception e) {
            // Log but still return 200 — we don't want LiveKit to endlessly retry
            // on business logic failures (e.g., meeting already ended)
            log.error("Error handling LiveKit webhook '{}' for room '{}': {}", 
                    eventName, meetingCode, e.getMessage());
        }

        return ResponseEntity.ok("ok");
    }

    /**
     * A participant connected to a LiveKit room.
     * Creates or re-activates their MeetingParticipant record in the DB.
     */
    private void handleParticipantJoined(String meetingCode, WebhookEvent event) {
        if (event.getParticipant() == null) return;

        String userIdStr = event.getParticipant().getIdentity();
        String livekitSid = event.getParticipant().getSid();

        try {
            Long userId = Long.parseLong(userIdStr);

            // Reuse existing joinMeeting logic (checks meeting status, capacity, de-duplication)
            MeetingParticipant participant = meetingService.joinMeeting(meetingCode, userId);

            // Store the LiveKit Participant SID so we can look it up on disconnect
            meetingService.setParticipantSessionId(participant.getId(), livekitSid);

            // Broadcast to STOMP so all connected frontends update their participant list
            signalingController.broadcast(
                    meetingCode,
                    MeetingEventType.PARTICIPANT_JOINED,
                    userId,
                    participant.getUser().getUsername(),
                    meetingMapper.toParticipantResponse(participant)
            );

            log.info("LiveKit: User {} joined room {} (SID: {})", userId, meetingCode, livekitSid);
        } catch (NumberFormatException e) {
            log.warn("LiveKit: Invalid user identity in webhook: '{}'", userIdStr);
        }
    }

    /**
     * A participant disconnected from a LiveKit room.
     * Marks their MeetingParticipant record as left (sets leftAt).
     * Idempotent — safe to receive multiple times for the same participant.
     */
    private void handleParticipantLeft(String meetingCode, WebhookEvent event) {
        if (event.getParticipant() == null) return;

        String livekitSid = event.getParticipant().getSid();

        // handleDisconnect finds the participant by sessionId (= LiveKit SID)
        // and sets leftAt. Returns null if not found (already left or unknown).
        MeetingParticipant participant = meetingService.handleDisconnect(livekitSid);
        if (participant != null) {
            // Broadcast to STOMP so all connected frontends remove this participant
            signalingController.broadcast(
                    meetingCode,
                    MeetingEventType.PARTICIPANT_LEFT,
                    participant.getUser().getId(),
                    participant.getUser().getUsername(),
                    null
            );

            log.info("LiveKit: User {} left room {} (SID: {})",
                    participant.getUser().getId(), meetingCode, livekitSid);
        } else {
            log.debug("LiveKit: participant_left for unknown SID {} in room {}", livekitSid, meetingCode);
        }
    }

    /**
     * A LiveKit room was closed (all participants left or room was deleted).
     * Ensures our meeting is marked as ENDED if it wasn't already.
     * <p>
     * Note: We do NOT call meetingService.endMeeting() because that method
     * requires host authorization. Instead, we directly check and update status.
     */
    private void handleRoomFinished(String meetingCode) {
        try {
            Meeting meeting = meetingService.getMeetingByCode(meetingCode);

            // Only end if still active — prevents double-ending
            if (meeting.getStatus() == MeetingStatus.ACTIVE) {
                // endMeeting() requires host auth via SecurityUtils, which we don't have
                // in a webhook context. Use a dedicated method instead.
                meetingService.endMeetingFromWebhook(meetingCode);
                log.info("LiveKit: Room {} finished — meeting marked as ENDED", meetingCode);
            } else {
                log.debug("LiveKit: room_finished for already-ended meeting {}", meetingCode);
            }
        } catch (Exception e) {
            log.error("LiveKit: Error handling room_finished for {}: {}", meetingCode, e.getMessage());
        }
    }
}
