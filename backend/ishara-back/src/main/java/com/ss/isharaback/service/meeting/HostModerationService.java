package com.ss.isharaback.service.meeting;

import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.User;
import com.ss.isharaback.model.enums.DisconnectReason;
import com.ss.isharaback.model.enums.MeetingAccessType;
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
    private final MeetingParticipantService participantService;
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

    /** Update room metadata (used by HostControlsSidebar for spotlight/mute/toggle moderation). */
    public void updateRoomMetadata(String meetingCode, String metadata) {
        Meeting meeting = access.getMeetingByCode(meetingCode);
        access.requireHost(meeting);

        liveKitService.updateRoomMetadata(meetingCode, metadata);

        log.info("Host updated room metadata in meeting {}", meetingCode);
    }

    /**
     * Switch the meeting's waiting-room access policy — the single source of truth for the
     * join gate. Switching to {@link MeetingAccessType#OPEN} admits everyone currently
     * waiting (reusing {@link MeetingParticipantService#admitAllPending}).
     */
    public void setAccessType(String meetingCode, MeetingAccessType accessType) {
        Meeting meeting = access.getMeetingByCode(meetingCode);
        access.requireHost(meeting);

        meeting.setAccessType(accessType);
        meetingRepository.save(meeting);

        if (accessType == MeetingAccessType.OPEN) {
            participantService.admitAllPending(meeting);
        }

        log.info("Host set access type to {} for meeting {}", accessType, meetingCode);
    }
}
