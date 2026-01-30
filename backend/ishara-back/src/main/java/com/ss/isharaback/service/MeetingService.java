package com.ss.isharaback.service;

import com.ss.isharaback.dto.meeting.*;
import com.ss.isharaback.exception.ResourceNotFoundException;
import com.ss.isharaback.model.*;
import com.ss.isharaback.model.enums.MeetingStatus;
import com.ss.isharaback.model.enums.MeetingType;
import com.ss.isharaback.model.enums.ParticipantRole;
import com.ss.isharaback.repository.MeetingRepository;
import com.ss.isharaback.repository.MeetingParticipantRepository;
import com.ss.isharaback.repository.UserRepository;
import com.ss.isharaback.util.SecurityUtils;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Random;

@Service
@RequiredArgsConstructor
@Slf4j
@Transactional
public class MeetingService {

    private final MeetingRepository meetingRepository;
    private final MeetingParticipantRepository participantRepository;
    private final UserRepository userRepository;

    /**
     * Create instant meeting
     */
    public MeetingCreatedResponse createInstantMeeting(CreateInstantMeetingRequest request) {
        String currentUserEmail = SecurityUtils.getCurrentUsername();
        User host = userRepository.findByEmail(currentUserEmail)
                .orElseThrow(() -> new ResourceNotFoundException("User not found"));

        String meetingCode = generateMeetingCode();

        Meeting meeting = Meeting.builder()
                .meetingCode(meetingCode)
                .host(host)
                .title(request.getTitle() != null ? request.getTitle() : "Quick Meeting")
                .description(request.getDescription())
                .type(MeetingType.INSTANT)
                .status(MeetingStatus.ACTIVE)
                .actualStartTime(OffsetDateTime.now())
                .startTime(null)
                .endTime(null)
                .build();

        meeting = meetingRepository.save(meeting);

        // Host auto-joins when creating instant meeting
        addParticipantToDatabase(meeting, host, ParticipantRole.HOST);

        log.info("Instant meeting created: {} by user: {}", meetingCode, currentUserEmail);

        return MeetingCreatedResponse.builder()
                .meetingId(meeting.getId())
                .meetingCode(meetingCode)
                .title(meeting.getTitle())
                .hostName(host.getUsername())
                .type("INSTANT")
                .build();
    }

    /**
     * Create a scheduled meeting
     */
    public MeetingCreatedResponse createScheduledMeeting(CreateScheduledMeetingRequest request) {
        String currentUserEmail = SecurityUtils.getCurrentUsername();
        User host = userRepository.findByEmail(currentUserEmail)
                .orElseThrow(() -> new ResourceNotFoundException("User not found"));

        String meetingCode = generateMeetingCode();

        Meeting meeting = Meeting.builder()
                .meetingCode(meetingCode)
                .host(host)
                .title(request.getTitle())
                .description(request.getDescription())
                .type(MeetingType.SCHEDULED)
                .status(MeetingStatus.SCHEDULED)
                .startTime(request.getScheduledStartTime())
                .endTime(request.getScheduledEndTime())
                .actualStartTime(null)
                .actualEndTime(null)
                .build();

        meeting = meetingRepository.save(meeting);

        log.info("Scheduled meeting created: {} by user: {}", meetingCode, currentUserEmail);

        return MeetingCreatedResponse.builder()
                .meetingId(meeting.getId())
                .meetingCode(meetingCode)
                .title(meeting.getTitle())
                .hostName(host.getUsername())
                .type("SCHEDULED")
                .scheduledStartTime(meeting.getStartTime())
                .build();
    }

    /**
     * Join meeting - creates NEW participation record each time
     */
    public MeetingParticipant joinMeeting(String meetingCode, Long userId) {
        Meeting meeting = getMeetingByCode(meetingCode);
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("User not found"));

        // Create NEW participation record (allows rejoining)
        ParticipantRole role = meeting.getHost().getId().equals(userId)
                ? ParticipantRole.HOST
                : ParticipantRole.PARTICIPANT;

        MeetingParticipant participant = addParticipantToDatabase(meeting, user, role);

        log.info("User {} joined meeting {} (session ID: {})", user.getUsername(), meetingCode, participant.getId());
        return participant;
    }

    /**
     * Leave meeting - updates the ACTIVE session
     */
    public void leaveMeeting(String meetingCode, Long userId) {
        Meeting meeting = getMeetingByCode(meetingCode);
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("User not found"));

        // ✅ Find and update the ACTIVE session
        MeetingParticipant participant = participantRepository
                .findActiveParticipant(meeting, user)
                .orElseThrow(() -> new ResourceNotFoundException("Active session not found"));

        participant.setLeftAt(OffsetDateTime.now());

        // Calculate duration
        long duration = 0;
        if (participant.getJoinedAt() != null) {
            duration = java.time.Duration.between(
                    participant.getJoinedAt(),
                    participant.getLeftAt()
            ).getSeconds();
        }

        participantRepository.save(participant);

        log.info("User {} left meeting {} (session duration: {} seconds)",
                user.getUsername(), meetingCode, duration);
    }

    /**
     * Start a scheduled meeting
     */
    public void startScheduledMeeting(String meetingCode) {
        Meeting meeting = getMeetingByCode(meetingCode);

        // Only host can start
        String currentUserEmail = SecurityUtils.getCurrentUsername();
        if (!meeting.getHost().getEmail().equals(currentUserEmail)) {
            throw new RuntimeException("Only host can start the meeting");
        }

        if (meeting.getType() != MeetingType.SCHEDULED) {
            throw new RuntimeException("Only scheduled meetings can be started");
        }

        meeting.setStatus(MeetingStatus.ACTIVE);
        meeting.setActualStartTime(OffsetDateTime.now());
        meetingRepository.save(meeting);

        // Host auto-joins when starting
        User host = meeting.getHost();
        if (!participantRepository.hasActiveSession(meeting, host)) {
            addParticipantToDatabase(meeting, host, ParticipantRole.HOST);
        }

        log.info("Scheduled meeting {} started by host", meetingCode);
    }

    /**
     * End meeting
     */
    public void endMeeting(String meetingCode) {
        Meeting meeting = getMeetingByCode(meetingCode);

        String currentUserEmail = SecurityUtils.getCurrentUsername();
        if (!meeting.getHost().getEmail().equals(currentUserEmail)) {
            throw new RuntimeException("Only host can end the meeting");
        }

        meeting.setStatus(MeetingStatus.ENDED);
        meeting.setActualEndTime(OffsetDateTime.now());
        meetingRepository.save(meeting);

        // Close all active sessions
        List<MeetingParticipant> activeParticipants = participantRepository
                .findActiveParticipantsByMeeting(meeting);

        for (MeetingParticipant participant : activeParticipants) {
            participant.setLeftAt(OffsetDateTime.now());
        }

        participantRepository.saveAll(activeParticipants);

        log.info("Meeting {} ended. Closed {} active sessions.", meetingCode, activeParticipants.size());
    }

    /**
     * Get a meeting by code
     */
    @Transactional(readOnly = true)
    public Meeting getMeetingByCode(String meetingCode) {
        return meetingRepository.findByMeetingCode(meetingCode)
                .orElseThrow(() -> new ResourceNotFoundException("Meeting not found: " + meetingCode));
    }

    /**
     * Helper: Add participant to database
     */
    private MeetingParticipant addParticipantToDatabase(
            Meeting meeting,
            User user,
            ParticipantRole role
    ) {
        MeetingParticipant participant = MeetingParticipant.builder()
                .meeting(meeting)
                .user(user)
                .role(role)
                .joinedAt(OffsetDateTime.now())
                .build();

        return participantRepository.save(participant);
    }

    /**
     * Generate unique meeting code (ABC-DEF-GHI format)
     */
    private String generateMeetingCode() {
        String characters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
        Random random = new Random();
        StringBuilder code = new StringBuilder();

        for (int i = 0; i < 9; i++) {
            if (i > 0 && i % 3 == 0) {
                code.append("-");
            }
            code.append(characters.charAt(random.nextInt(characters.length())));
        }

        String meetingCode = code.toString();

        if (meetingRepository.existsByMeetingCode(meetingCode)) {
            return generateMeetingCode();
        }

        return meetingCode;
    }
}