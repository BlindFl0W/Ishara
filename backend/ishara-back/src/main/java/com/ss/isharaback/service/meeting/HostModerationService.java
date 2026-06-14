package com.ss.isharaback.service.meeting;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.User;
import com.ss.isharaback.model.enums.DisconnectReason;
import com.ss.isharaback.repository.MeetingParticipantRepository;
import com.ss.isharaback.repository.MeetingRepository;
import com.ss.isharaback.service.LiveKitService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;

/**
 * Host moderation actions backed by the LiveKit server API: kick, mute, spotlight, and
 * raw room-metadata updates. Split out of the former {@code MeetingService} god class.
 */
@Service
@RequiredArgsConstructor
@Slf4j
@Transactional
public class HostModerationService {

    private final MeetingRepository meetingRepository;
    private final MeetingParticipantRepository participantRepository;
    private final LiveKitService liveKitService;
    private final ObjectMapper objectMapper;
    private final MeetingAccess access;

    /** Kick (forcibly remove) an active participant from the LiveKit room. */
    public void kickParticipant(String meetingCode, Long targetUserId) {
        Meeting meeting = access.getMeetingByCode(meetingCode);
        access.requireHost(meeting);

        User targetUser = access.getUserById(targetUserId);

        // Record HOST_KICKED on the active row BEFORE removing from LiveKit so the
        // sticky re-admit check excludes it (kicked users must re-knock) and the later
        // participant_left webhook does not double-close the session.
        participantRepository.findActiveParticipant(meeting, targetUser).ifPresent(participant -> {
            participant.setLeftAt(OffsetDateTime.now());
            participant.setDisconnectReason(DisconnectReason.HOST_KICKED.name());
            participantRepository.save(participant);
        });

        String identity = String.valueOf(targetUserId);
        liveKitService.removeParticipant(meetingCode, identity);

        log.info("Host kicked user {} from meeting {}", targetUserId, meetingCode);
    }

    /** Server-side mute a participant's track via the LiveKit API. */
    public void muteParticipant(String meetingCode, Long targetUserId, String trackSid, boolean muted) {
        Meeting meeting = access.getMeetingByCode(meetingCode);
        access.requireHost(meeting);

        String identity = String.valueOf(targetUserId);
        liveKitService.muteParticipant(meetingCode, identity, trackSid, muted);

        log.info("Host {} track {} of user {} in meeting {}",
                muted ? "muted" : "unmuted", trackSid, targetUserId, meetingCode);
    }

    /** Update room metadata (used by HostControlsSidebar for all moderation toggles). */
    public void updateRoomMetadata(String meetingCode, String metadata) {
        Meeting meeting = access.getMeetingByCode(meetingCode);
        access.requireHost(meeting);

        // Persist accessType as the server-side source of truth for the join gate so
        // the knock path never has to call LiveKit. Only update when the payload
        // actually carries it (spotlight and other metadata writes won't).
        String accessType = extractAccessType(metadata);
        if (accessType != null) {
            meeting.setAccessType(accessType);
            meetingRepository.save(meeting);
        }

        liveKitService.updateRoomMetadata(meetingCode, metadata);

        log.info("Host updated room metadata in meeting {}", meetingCode);
    }

    private String extractAccessType(String metadataJson) {
        if (metadataJson == null || metadataJson.isBlank()) {
            return null;
        }
        try {
            JsonNode accessType = objectMapper.readTree(metadataJson).get("accessType");
            return (accessType != null && !accessType.isNull()) ? accessType.asText() : null;
        } catch (Exception e) {
            log.warn("Failed to parse room metadata '{}': {}", metadataJson, e.getMessage());
            return null;
        }
    }
}
