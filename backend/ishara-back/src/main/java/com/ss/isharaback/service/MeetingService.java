package com.ss.isharaback.service;

import com.ss.isharaback.dto.meeting.*;
import com.ss.isharaback.dto.meeting.signal.ChatMessageResponse;
import com.ss.isharaback.dto.meeting.signal.MeetingEventMessage;
import com.ss.isharaback.dto.participant.MeetingParticipantResponse;
import com.ss.isharaback.exception.ResourceNotFoundException;
import com.ss.isharaback.exception.UnauthorizedException;
import com.ss.isharaback.mapper.MeetingMapper;
import com.ss.isharaback.model.*;
import com.ss.isharaback.model.enums.*;
import com.ss.isharaback.repository.MeetingChatRepository;
import com.ss.isharaback.repository.MeetingParticipantRepository;
import com.ss.isharaback.repository.MeetingRepository;
import com.ss.isharaback.repository.UserRepository;
import com.ss.isharaback.util.SecurityUtils;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.messaging.simp.SimpMessagingTemplate;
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
    private final LiveKitService liveKitService;
    private final SimpMessagingTemplate messagingTemplate;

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
                .status(MeetingStatus.CREATED)
                .actualStartTime(OffsetDateTime.now())
                .settings(settings)
                .build();

        meeting = meetingRepository.save(meeting);

        // Host auto-joins instantly
        addParticipantToDatabase(meeting, host, ParticipantRole.HOST, WaitingRoomStatus.ADMITTED);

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
            addParticipantToDatabase(meeting, host, ParticipantRole.HOST, WaitingRoomStatus.ADMITTED);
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

    /**
     * End a meeting triggered by a LiveKit webhook (room_finished event).
     * Unlike {@link #endMeeting(String)}, this does NOT require host authorization,
     * because webhook calls have no SecurityContext — they come from the LiveKit
     * server,
     * not from an authenticated browser user.
     * <p>
     * Only transitions ACTIVE → ENDED. Silently ignores meetings that are already
     * ENDED.
     */
    public void endMeetingFromWebhook(String meetingCode) {
        Meeting meeting = getMeetingByCode(meetingCode);

        if (meeting.getStatus() != MeetingStatus.ACTIVE) {
            log.debug("Webhook: Meeting {} is already {} — skipping endMeetingFromWebhook",
                    meetingCode, meeting.getStatus());
            return;
        }

        meeting.setStatus(MeetingStatus.ENDED);
        meeting.setActualEndTime(OffsetDateTime.now());
        meetingRepository.save(meeting);

        List<MeetingParticipant> activeParticipants = participantRepository.findActiveParticipantsByMeeting(meeting);
        OffsetDateTime now = OffsetDateTime.now();
        activeParticipants.forEach(p -> p.setLeftAt(now));
        participantRepository.saveAll(activeParticipants);

        log.info("Meeting {} ended via webhook. Closed {} active sessions.", meetingCode, activeParticipants.size());
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // Participant management
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * Join a meeting. Handles the waiting room gate.
     * <p>
     * If the meeting has waitingRoomEnabled=true AND the user is not the host:
     * → Creates a PENDING participant (no token issued yet)
     * → Notifies the host via STOMP: PARTICIPANT_WAITING
     * Otherwise:
     * → Creates an ADMITTED participant (token will be issued by the token
     * controller)
     * <p>
     * Always idempotent — returns existing record if user already has an active
     * session.
     */
    public MeetingParticipant joinMeeting(String meetingCode, Long userId) {
        Meeting meeting = getMeetingByCode(meetingCode);
        User user = getUserById(userId);

        validateMeetingActive(meeting);

        // Idempotent: return existing active session (e.g. host re-joining or page
        // refresh)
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

        boolean isHost = meeting.getHost().getId().equals(userId);
        ParticipantRole role = isHost ? ParticipantRole.HOST : ParticipantRole.PARTICIPANT;
        boolean waitingRoomEnabled = meeting.getSettings().getWaitingRoomEnabled();

        // Waiting room gate: non-host participants go to PENDING if waiting room is on
        WaitingRoomStatus admissionStatus = (!isHost && waitingRoomEnabled)
                ? WaitingRoomStatus.PENDING
                : WaitingRoomStatus.ADMITTED;

        MeetingParticipant participant = addParticipantToDatabase(meeting, user, role, admissionStatus);

        if (admissionStatus == WaitingRoomStatus.PENDING) {
            // Notify the host that a participant is waiting
            broadcastToMeeting(meetingCode, MeetingEventType.PARTICIPANT_WAITING,
                    userId, user.getUsername(), meetingMapper.toParticipantResponse(participant));
            log.info("User {} placed in waiting room for meeting {}", user.getUsername(), meetingCode);
        } else {
            log.info("User {} joined meeting {} (participantId: {})",
                    user.getUsername(), meetingCode, participant.getId());
        }

        return participant;
    }

    /**
     * Leave a meeting. Updates the active session's leftAt timestamp.
     * Real-time state cleanup (mic/cam) is handled by LiveKit on the SFU.
     */
    public void leaveMeeting(String meetingCode, Long userId) {
        Meeting meeting = getMeetingByCode(meetingCode);
        User user = getUserById(userId);

        MeetingParticipant participant = participantRepository
                .findActiveParticipant(meeting, user)
                .orElseThrow(() -> new ResourceNotFoundException("Active session not found"));

        participant.setLeftAt(OffsetDateTime.now());
        participant.setDisconnectReason("CLIENT_INITIATED");
        participantRepository.save(participant);

        long duration = participant.getJoinedAt() != null
                ? java.time.Duration.between(participant.getJoinedAt(), participant.getLeftAt()).getSeconds()
                : 0;
        log.info("User {} left meeting {} (duration: {}s)", user.getUsername(), meetingCode, duration);
    }

    /**
     * Handle abrupt disconnect — looks up participant by LiveKit Participant SID.
     * Returns the affected participant for DB update (via webhook), or null if not
     * found.
     */
    public MeetingParticipant handleDisconnect(String livekitParticipantSid, String disconnectReason) {
        return participantRepository.findActiveBySessionId(livekitParticipantSid)
                .map(participant -> {
                    participant.setLeftAt(OffsetDateTime.now());
                    participant.setDisconnectReason(disconnectReason);
                    participantRepository.save(participant);
                    log.info("Participant {} disconnected (SID: {}, reason: {})",
                            participant.getUser().getUsername(), livekitParticipantSid, disconnectReason);
                    return participant;
                })
                .orElse(null);
    }

    /**
     * Link the LiveKit Participant SID and identity to the participant record.
     * Called from the webhook controller on {@code participant_joined}.
     */
    public void setLivekitParticipantInfo(Long participantId, String livekitSid, String livekitIdentity) {
        MeetingParticipant participant = participantRepository.findById(participantId)
                .orElseThrow(() -> new ResourceNotFoundException("Participant not found"));
        participant.setLivekitParticipantSid(livekitSid);
        participant.setLivekitIdentity(livekitIdentity);
        participantRepository.save(participant);
    }

    /**
     * Save the LiveKit room SID to the Meeting record.
     * Called from the webhook controller on {@code room_started}.
     */
    public void saveLivekitRoomSid(String meetingCode, String livekitRoomSid) {
        Meeting meeting = getMeetingByCode(meetingCode);
        meeting.setLivekitRoomSid(livekitRoomSid);
        meeting.setStatus(MeetingStatus.ACTIVE);
        meetingRepository.save(meeting);
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // Host Management
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * Admit a waiting participant into the meeting.
     * Sets their waitingRoomStatus to ADMITTED and notifies them via STOMP.
     * The frontend then retries the token endpoint which will issue a live token.
     */
    public void admitParticipant(String meetingCode, Long targetUserId) {
        Meeting meeting = getMeetingByCode(meetingCode);
        requireHost(meeting);

        User targetUser = getUserById(targetUserId);
        MeetingParticipant participant = participantRepository
                .findActiveParticipant(meeting, targetUser)
                .orElseThrow(() -> new ResourceNotFoundException("Participant not in waiting room"));

        if (participant.getWaitingRoomStatus() != WaitingRoomStatus.PENDING) {
            throw new IllegalStateException("Participant is not in PENDING state");
        }

        participant.setWaitingRoomStatus(WaitingRoomStatus.ADMITTED);
        participantRepository.save(participant);

        // Notify the waiting user so their frontend retries the token endpoint
        broadcastToUser(targetUser.getEmail(), MeetingEventType.PARTICIPANT_ADMITTED,
                targetUserId, targetUser.getUsername(), null);

        log.info("Host admitted user {} into meeting {}", targetUser.getUsername(), meetingCode);
    }

    /**
     * Deny a waiting participant entry to the meeting.
     * Sets their waitingRoomStatus to DENIED and notifies them via STOMP.
     */
    public void denyParticipant(String meetingCode, Long targetUserId) {
        Meeting meeting = getMeetingByCode(meetingCode);
        requireHost(meeting);

        User targetUser = getUserById(targetUserId);
        MeetingParticipant participant = participantRepository
                .findActiveParticipant(meeting, targetUser)
                .orElseThrow(() -> new ResourceNotFoundException("Participant not in waiting room"));

        participant.setWaitingRoomStatus(WaitingRoomStatus.DENIED);
        participant.setLeftAt(OffsetDateTime.now());
        participant.setDisconnectReason("HOST_DENIED");
        participantRepository.save(participant);

        broadcastToUser(targetUser.getEmail(), MeetingEventType.PARTICIPANT_DENIED,
                targetUserId, targetUser.getUsername(), null);

        log.info("Host denied user {} entry to meeting {}", targetUser.getUsername(), meetingCode);
    }

    /**
     * Kick (forcibly remove) an active participant from the LiveKit room.
     * LiveKit fires participant_left webhook with reason SERVER_KICKED,
     * which updates leftAt in the DB automatically.
     */
    public void kickParticipant(String meetingCode, Long targetUserId) {
        Meeting meeting = getMeetingByCode(meetingCode);
        requireHost(meeting);

        // Call LiveKit server API to remove the participant
        String identity = String.valueOf(targetUserId);
        liveKitService.removeParticipant(meetingCode, identity);

        log.info("Host kicked user {} from meeting {}", targetUserId, meetingCode);
        // leftAt and disconnectReason are set automatically by the participant_left
        // webhook
    }

    /**
     * Server-side mute a participant's track via the LiveKit API.
     * The participant receives a forced mute event on their client.
     */
    public void muteParticipant(String meetingCode, Long targetUserId, String trackSid, boolean muted) {
        Meeting meeting = getMeetingByCode(meetingCode);
        requireHost(meeting);

        String identity = String.valueOf(targetUserId);
        liveKitService.muteParticipant(meetingCode, identity, trackSid, muted);

        log.info("Host {} track {} of user {} in meeting {}",
                muted ? "muted" : "unmuted", trackSid, targetUserId, meetingCode);
    }

    /**
     * Set spotlight on a specific participant for the whole meeting.
     * Updates LiveKit room metadata to {"spotlight": "identity"}.
     * All clients react to RoomEvent.RoomMetadataChanged in real-time.
     */
    public void setSpotlight(String meetingCode, String targetIdentity) {
        Meeting meeting = getMeetingByCode(meetingCode);
        requireHost(meeting);

        String metadata = "{\"spotlight\":\"" + targetIdentity + "\"}";
        liveKitService.updateRoomMetadata(meetingCode, metadata);

        log.info("Host set spotlight on participant '{}' in meeting {}", targetIdentity, meetingCode);
    }

    /**
     * Clear the spotlight, returning the meeting to normal grid layout.
     */
    public void clearSpotlight(String meetingCode) {
        Meeting meeting = getMeetingByCode(meetingCode);
        requireHost(meeting);

        liveKitService.updateRoomMetadata(meetingCode, "{}");

        log.info("Host cleared spotlight in meeting {}", meetingCode);
    }

    public void updateRoomMetadata(String meetingCode, String metadata) {
        Meeting meeting = getMeetingByCode(meetingCode);
        requireHost(meeting);

        liveKitService.updateRoomMetadata(meetingCode, metadata);

        log.info("Host updated room metadata in meeting {}", meetingCode);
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
                            ? participantRepository.countDistinctUsersByMeeting(m)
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
        // CREATED = instant meeting in DB, host hasn't connected to LiveKit yet
        // ACTIVE = at least one participant has connected (room_started webhook fired)
        if (meeting.getStatus() != MeetingStatus.ACTIVE && meeting.getStatus() != MeetingStatus.CREATED) {
            throw new IllegalStateException(
                    "Meeting is not joinable (status: " + meeting.getStatus() + ")");
        }
    }

    private void requireHost(Meeting meeting) {
        String currentEmail = SecurityUtils.getCurrentUsername();
        if (!meeting.getHost().getEmail().equals(currentEmail)) {
            throw new UnauthorizedException("Only the host can perform this action");
        }
    }

    private MeetingParticipant addParticipantToDatabase(
            Meeting meeting, User user, ParticipantRole role, WaitingRoomStatus admissionStatus) {
        MeetingParticipant participant = MeetingParticipant.builder()
                .meeting(meeting)
                .user(user)
                .role(role)
                .joinedAt(OffsetDateTime.now())
                .waitingRoomStatus(admissionStatus)
                .build();
        return participantRepository.save(participant);
    }

    // ── STOMP helpers ─────────────────────────────────────────────────────────

    /**
     * Broadcast a meeting event to all subscribers of /topic/meeting/{code}/events.
     */
    private void broadcastToMeeting(String meetingCode, MeetingEventType type,
            Long userId, String username, Object data) {
        MeetingEventMessage event = MeetingEventMessage.builder()
                .type(type)
                .userId(userId)
                .username(username)
                .data(data)
                .timestamp(OffsetDateTime.now())
                .build();
        messagingTemplate.convertAndSend("/topic/meeting/" + meetingCode + "/events", event);
    }

    /** Send an event to a single user's private queue (for admission decisions). */
    private void broadcastToUser(String userEmail, MeetingEventType type,
            Long userId, String username, Object data) {
        MeetingEventMessage event = MeetingEventMessage.builder()
                .type(type)
                .userId(userId)
                .username(username)
                .data(data)
                .timestamp(OffsetDateTime.now())
                .build();
        messagingTemplate.convertAndSendToUser(userEmail, "/queue/meeting-events", event);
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
