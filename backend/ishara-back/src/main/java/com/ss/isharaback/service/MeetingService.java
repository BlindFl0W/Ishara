package com.ss.isharaback.service;

import com.ss.isharaback.dto.meeting.*;
import com.ss.isharaback.dto.meeting.signal.ChatMessageResponse;
import com.ss.isharaback.dto.meeting.signal.MediaStateMessage;
import com.ss.isharaback.dto.participant.MeetingParticipantResponse;
import com.ss.isharaback.exception.ResourceNotFoundException;
import com.ss.isharaback.exception.UnauthorizedException;
import com.ss.isharaback.mapper.MeetingMapper;
import com.ss.isharaback.model.*;
import com.ss.isharaback.model.enums.MeetingStatus;
import com.ss.isharaback.model.enums.MeetingType;
import com.ss.isharaback.model.enums.ParticipantRole;
import com.ss.isharaback.repository.MeetingChatRepository;
import com.ss.isharaback.repository.MeetingParticipantRepository;
import com.ss.isharaback.repository.MeetingRepository;
import com.ss.isharaback.repository.UserRepository;
import com.ss.isharaback.util.SecurityUtils;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Slf4j
@Transactional
public class MeetingService {

    private final MeetingRepository meetingRepository;
    private final MeetingParticipantRepository participantRepository;
    private final MeetingChatRepository chatRepository;
    private final UserRepository userRepository;
    private final MeetingMapper meetingMapper;

    @Value("${meeting.default-max-participants:10}")
    private int defaultMaxParticipants;

    // ═══════════════════════════════════════════════════════════════════════════
    // Meeting creation
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * Create an instant meeting that starts immediately.
     * Host is automatically added as the first participant.
     */
    public MeetingCreatedResponse createInstantMeeting(CreateInstantMeetingRequest request) {
        User host = getCurrentUser();
        String meetingCode = generateMeetingCode();

        MeetingSettings settings = buildSettings(request.getSettings());

        Meeting meeting = Meeting.builder()
                .meetingCode(meetingCode)
                .host(host)
                .title(request.getTitle() != null ? request.getTitle() : "Quick Meeting")
                .description(request.getDescription())
                .type(MeetingType.INSTANT)
                .status(MeetingStatus.ACTIVE)
                .actualStartTime(OffsetDateTime.now())
                .settings(settings)
                .build();

        meeting = meetingRepository.save(meeting);

        // Host auto-joins instantly
        addParticipantToDatabase(meeting, host, ParticipantRole.HOST, settings.getMuteOnJoin());

        log.info("Instant meeting created: {} by user: {}", meetingCode, host.getEmail());

        return MeetingCreatedResponse.builder()
                .meetingId(meeting.getId())
                .meetingCode(meetingCode)
                .title(meeting.getTitle())
                .hostName(host.getUsername())
                .type("INSTANT")
                .joinUrl(buildJoinUrl(meetingCode))
                .settings(settings)
                .build();
    }

    /**
     * Create a scheduled meeting for a future date.
     * Host does NOT join immediately — they start it later via
     * startScheduledMeeting().
     */
    public MeetingCreatedResponse createScheduledMeeting(CreateScheduledMeetingRequest request) {
        User host = getCurrentUser();
        String meetingCode = generateMeetingCode();

        MeetingSettings settings = buildSettings(request.getSettings());

        Meeting meeting = Meeting.builder()
                .meetingCode(meetingCode)
                .host(host)
                .title(request.getTitle())
                .description(request.getDescription())
                .type(MeetingType.SCHEDULED)
                .status(MeetingStatus.SCHEDULED)
                .startTime(request.getScheduledStartTime())
                .endTime(request.getScheduledEndTime())
                .settings(settings)
                .build();

        meeting = meetingRepository.save(meeting);

        log.info("Scheduled meeting created: {} by user: {}", meetingCode, host.getEmail());

        return MeetingCreatedResponse.builder()
                .meetingId(meeting.getId())
                .meetingCode(meetingCode)
                .title(meeting.getTitle())
                .hostName(host.getUsername())
                .type("SCHEDULED")
                .scheduledStartTime(meeting.getStartTime())
                .joinUrl(buildJoinUrl(meetingCode))
                .settings(settings)
                .build();
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // Meeting lifecycle
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * Start a scheduled meeting. Only the host can do this.
     */
    public void startScheduledMeeting(String meetingCode) {
        Meeting meeting = getMeetingByCode(meetingCode);
        requireHost(meeting);

        if (meeting.getType() != MeetingType.SCHEDULED) {
            throw new IllegalStateException("Only scheduled meetings can be started this way");
        }
        if (meeting.getStatus() != MeetingStatus.SCHEDULED) {
            throw new IllegalStateException("Meeting is not in SCHEDULED status");
        }

        meeting.setStatus(MeetingStatus.ACTIVE);
        meeting.setActualStartTime(OffsetDateTime.now());
        meetingRepository.save(meeting);

        User host = meeting.getHost();
        if (!participantRepository.hasActiveSession(meeting, host)) {
            addParticipantToDatabase(meeting, host, ParticipantRole.HOST,
                    meeting.getSettings().getMuteOnJoin());
        }

        log.info("Scheduled meeting {} started by host", meetingCode);
    }

    /**
     * End a meeting. Only the host can do this.
     * Closes all active participant sessions.
     */
    public void endMeeting(String meetingCode) {
        Meeting meeting = getMeetingByCode(meetingCode);
        requireHost(meeting);

        meeting.setStatus(MeetingStatus.ENDED);
        meeting.setActualEndTime(OffsetDateTime.now());
        meetingRepository.save(meeting);

        List<MeetingParticipant> activeParticipants = participantRepository.findActiveParticipantsByMeeting(meeting);
        OffsetDateTime now = OffsetDateTime.now();
        activeParticipants.forEach(p -> p.setLeftAt(now));
        participantRepository.saveAll(activeParticipants);

        log.info("Meeting {} ended. Closed {} active sessions.", meetingCode, activeParticipants.size());
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // Participant management
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * Join a meeting. Validates meeting is ACTIVE and participant cap is not
     * exceeded.
     * Returns the saved MeetingParticipant so the signaling controller can attach
     * the WebSocket sessionId to it.
     */
    public MeetingParticipant joinMeeting(String meetingCode, Long userId) {
        Meeting meeting = getMeetingByCode(meetingCode);
        User user = getUserById(userId);

        validateMeetingActive(meeting);

        // If the user already has an active session (e.g. host auto-joined at creation),
        // return the existing record so the WebSocket sessionId can be linked to it.
        var existing = participantRepository.findActiveParticipant(meeting, user);
        if (existing.isPresent()) {
            log.info("User {} re-joined meeting {} (existing participantId: {})",
                    user.getUsername(), meetingCode, existing.get().getId());
            return existing.get();
        }

        long currentCount = participantRepository.countActiveParticipantsByMeeting(meeting);
        int maxAllowed = meeting.getSettings().getMaxParticipants();
        if (currentCount >= maxAllowed) {
            throw new IllegalStateException(
                    "Meeting is full (%d/%d participants)".formatted(currentCount, maxAllowed));
        }

        ParticipantRole role = meeting.getHost().getId().equals(userId)
                ? ParticipantRole.HOST
                : ParticipantRole.PARTICIPANT;

        MeetingParticipant participant = addParticipantToDatabase(
                meeting, user, role, meeting.getSettings().getMuteOnJoin());

        log.info("User {} joined meeting {} (participantId: {})",
                user.getUsername(), meetingCode, participant.getId());
        return participant;
    }

    /**
     * Leave a meeting. Updates the active session's leftAt timestamp.
     */
    public void leaveMeeting(String meetingCode, Long userId) {
        Meeting meeting = getMeetingByCode(meetingCode);
        User user = getUserById(userId);

        MeetingParticipant participant = participantRepository
                .findActiveParticipant(meeting, user)
                .orElseThrow(() -> new ResourceNotFoundException("Active session not found"));

        participant.setLeftAt(OffsetDateTime.now());
        participant.setHandRaised(false);
        participant.setScreenSharing(false);
        participantRepository.save(participant);

        long duration = participant.getJoinedAt() != null
                ? java.time.Duration.between(participant.getJoinedAt(), participant.getLeftAt()).getSeconds()
                : 0;
        log.info("User {} left meeting {} (duration: {}s)", user.getUsername(), meetingCode, duration);
    }

    /**
     * Handle abrupt WebSocket disconnect — looks up participant by session ID.
     * Returns the affected participant for event broadcasting, or null if not
     * found.
     */
    public MeetingParticipant handleDisconnect(String sessionId) {
        return participantRepository.findActiveBySessionId(sessionId)
                .map(participant -> {
                    participant.setLeftAt(OffsetDateTime.now());
                    participant.setHandRaised(false);
                    participant.setScreenSharing(false);
                    participantRepository.save(participant);
                    log.info("Participant {} disconnected (session: {})",
                            participant.getUser().getUsername(), sessionId);
                    return participant;
                })
                .orElse(null);
    }

    /**
     * Link a WebSocket session ID to a participant record.
     * Called in the signaling controller after join.
     */
    public void setParticipantSessionId(Long participantId, String sessionId) {
        MeetingParticipant participant = participantRepository.findById(participantId)
                .orElseThrow(() -> new ResourceNotFoundException("Participant not found"));
        participant.setSessionId(sessionId);
        participantRepository.save(participant);
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // Media state & hand raise
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * Update a participant's media state (mic, camera, screen share).
     * Only non-null fields in the request are applied — partial update.
     */
    public MeetingParticipant updateMediaState(String meetingCode, Long userId, MediaStateMessage state) {
        Meeting meeting = getMeetingByCode(meetingCode);
        User user = getUserById(userId);

        MeetingParticipant participant = participantRepository
                .findActiveParticipant(meeting, user)
                .orElseThrow(() -> new ResourceNotFoundException("Active session not found"));

        if (state.getAudioEnabled() != null) {
            participant.setAudioEnabled(state.getAudioEnabled());
        }
        if (state.getVideoEnabled() != null) {
            participant.setVideoEnabled(state.getVideoEnabled());
        }
        if (state.getScreenSharing() != null) {
            if (state.getScreenSharing() && !meeting.getSettings().getScreenShareEnabled()) {
                throw new IllegalStateException("Screen sharing is disabled in this meeting");
            }
            participant.setScreenSharing(state.getScreenSharing());
        }

        return participantRepository.save(participant);
    }

    /**
     * Toggle hand raise for a participant.
     */
    public MeetingParticipant toggleHandRaise(String meetingCode, Long userId) {
        Meeting meeting = getMeetingByCode(meetingCode);
        User user = getUserById(userId);

        MeetingParticipant participant = participantRepository
                .findActiveParticipant(meeting, user)
                .orElseThrow(() -> new ResourceNotFoundException("Active session not found"));

        participant.setHandRaised(!participant.isHandRaised());
        return participantRepository.save(participant);
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // Chat
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * Persist a chat message in real-time. Validates chat is enabled in settings.
     */
    public MeetingChat saveChatMessage(String meetingCode, Long userId, String message) {
        Meeting meeting = getMeetingByCode(meetingCode);

        if (!meeting.getSettings().getChatEnabled()) {
            throw new IllegalStateException("Chat is disabled in this meeting");
        }

        validateMeetingActive(meeting);

        User sender = getUserById(userId);

        MeetingChat chat = MeetingChat.builder()
                .meeting(meeting)
                .sender(sender)
                .senderName(sender.getUsername())
                .message(message)
                .build();

        return chatRepository.save(chat);
    }

    /**
     * Returns ordered chat history for a meeting.
     */
    @Transactional(readOnly = true)
    public List<ChatMessageResponse> getMeetingChatHistory(String meetingCode) {
        Meeting meeting = getMeetingByCode(meetingCode);
        List<MeetingChat> chats = chatRepository.findByMeetingOrderBySentAtAsc(meeting);
        return meetingMapper.toChatMessageResponseList(chats);
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // Queries
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * Full meeting detail — participants, chat, recordings, summaries.
     */
    @Transactional(readOnly = true)
    public MeetingDetailResponse getMeetingDetail(String meetingCode) {
        Meeting meeting = getMeetingByCode(meetingCode);
        List<MeetingParticipant> active = participantRepository
                .findActiveParticipantsByMeeting(meeting);
        List<MeetingParticipantResponse> participantResponses = meetingMapper.toParticipantResponseList(active);
        List<ChatMessageResponse> chatMessages = meetingMapper.toChatMessageResponseList(
                chatRepository.findByMeetingOrderBySentAtAsc(meeting));
        return meetingMapper.toMeetingDetailResponse(meeting, participantResponses, chatMessages);
    }

    /**
     * Active participants in a meeting.
     */
    @Transactional(readOnly = true)
    public List<MeetingParticipantResponse> getActiveParticipants(String meetingCode) {
        Meeting meeting = getMeetingByCode(meetingCode);
        return meetingMapper.toParticipantResponseList(
                participantRepository.findActiveParticipantsByMeeting(meeting));
    }

    /**
     * All meetings the current user is associated with (hosted or participated in).
     */
    @Transactional(readOnly = true)
    public List<MeetingResponse> getUserMeetings() {
        String email = SecurityUtils.getCurrentUsername();
        List<Meeting> hosted = meetingRepository.findByHostEmailOrderByCreatedAtDesc(email);
        List<Meeting> participated = meetingRepository.findMeetingsParticipatedByEmail(email);

        // Merge and de-duplicate
        List<Meeting> all = new ArrayList<>(hosted);
        participated.stream()
                .filter(m -> hosted.stream().noneMatch(h -> h.getId().equals(m.getId())))
                .forEach(all::add);

        return all.stream()
                .map(m -> {
                    // For ended meetings, show how many people joined in total.
                    // For active/scheduled, show the current live count.
                    long count = m.getStatus() == MeetingStatus.ENDED
                            ? participantRepository.countAllParticipantsByMeeting(m)
                            : participantRepository.countActiveParticipantsByMeeting(m);
                    return meetingMapper.toMeetingResponse(m, (int) count);
                })
                .collect(Collectors.toList());
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // Helpers
    // ═══════════════════════════════════════════════════════════════════════════

    @Transactional(readOnly = true)
    public Meeting getMeetingByCode(String meetingCode) {
        return meetingRepository.findByMeetingCode(meetingCode)
                .orElseThrow(() -> new ResourceNotFoundException("Meeting not found: " + meetingCode));
    }

    private void validateMeetingActive(Meeting meeting) {
        if (meeting.getStatus() != MeetingStatus.ACTIVE) {
            throw new IllegalStateException(
                    "Meeting is not active (status: " + meeting.getStatus() + ")");
        }
    }

    private void requireHost(Meeting meeting) {
        String currentEmail = SecurityUtils.getCurrentUsername();
        if (!meeting.getHost().getEmail().equals(currentEmail)) {
            throw new UnauthorizedException("Only the host can perform this action");
        }
    }

    private MeetingParticipant addParticipantToDatabase(
            Meeting meeting, User user, ParticipantRole role, boolean muteOnJoin) {
        MeetingParticipant participant = MeetingParticipant.builder()
                .meeting(meeting)
                .user(user)
                .role(role)
                .joinedAt(OffsetDateTime.now())
                .audioEnabled(!muteOnJoin) // respect mute-on-join setting
                .videoEnabled(true)
                .screenSharing(false)
                .handRaised(false)
                .build();
        return participantRepository.save(participant);
    }

    private User getCurrentUser() {
        String email = SecurityUtils.getCurrentUsername();
        return userRepository.findByEmail(email)
                .orElseThrow(() -> new ResourceNotFoundException("User not found"));
    }

    private User getUserById(Long userId) {
        return userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("User not found: " + userId));
    }

    private MeetingSettings buildSettings(MeetingSettings requested) {
        if (requested == null) {
            return MeetingSettings.builder()
                    .maxParticipants(defaultMaxParticipants)
                    .build();
        }
        // Fill in any null fields with defaults
        if (requested.getWaitingRoomEnabled() == null)
            requested.setWaitingRoomEnabled(false);
        if (requested.getMuteOnJoin() == null)
            requested.setMuteOnJoin(false);
        if (requested.getChatEnabled() == null)
            requested.setChatEnabled(true);
        if (requested.getScreenShareEnabled() == null)
            requested.setScreenShareEnabled(true);
        if (requested.getMaxParticipants() == null || requested.getMaxParticipants() <= 0) {
            requested.setMaxParticipants(defaultMaxParticipants);
        }
        return requested;
    }

    private String buildJoinUrl(String meetingCode) {
        // Frontend convention — adjust to your actual frontend URL
        return "http://localhost:5173/meeting/" + meetingCode;
    }

    /**
     * Generate unique meeting code in ABC-DEF-GHI format.
     */
    private String generateMeetingCode() {
        String chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
        Random random = new Random();
        StringBuilder code = new StringBuilder();
        for (int i = 0; i < 9; i++) {
            if (i > 0 && i % 3 == 0)
                code.append("-");
            code.append(chars.charAt(random.nextInt(chars.length())));
        }
        String result = code.toString();
        return meetingRepository.existsByMeetingCode(result) ? generateMeetingCode() : result;
    }
}