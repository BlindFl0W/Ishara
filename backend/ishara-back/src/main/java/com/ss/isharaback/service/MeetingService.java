package com.ss.isharaback.service;

import com.ss.isharaback.dto.meeting.*;
import com.ss.isharaback.dto.meeting.signal.ChatMessageResponse;
import com.ss.isharaback.dto.meeting.signal.MeetingEventMessage;
import com.ss.isharaback.dto.participant.MeetingParticipantResponse;
import com.ss.isharaback.exception.ResourceNotFoundException;
import com.ss.isharaback.exception.UnauthorizedException;
import com.ss.isharaback.exception.BadRequestException;
import com.ss.isharaback.mapper.MeetingMapper;
import com.ss.isharaback.model.*;
import com.ss.isharaback.model.enums.*;
import com.ss.isharaback.repository.MeetingChatRepository;
import com.ss.isharaback.repository.MeetingParticipantRepository;
import com.ss.isharaback.repository.MeetingRepository;
import com.ss.isharaback.repository.UserRepository;
import com.ss.isharaback.util.SecurityUtils;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.security.SecureRandom;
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
    private final ObjectMapper objectMapper = new ObjectMapper();

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final String CODE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

    /**
     * Create an INSTANT meeting that starts immediately.
     * Generates a LiveKit token for the host so they can skip the greenroom and
     * connect directly to the room.
     */
    public InstantMeetingCreatedResponse createInstantMeeting(CreateInstantMeetingRequest request) {
        User host = getCurrentUser();
        String meetingCode = generateMeetingCode();

        Meeting meeting = Meeting.builder()
                .meetingCode(meetingCode)
                .host(host)
                .title(request.getTitle() != null ? request.getTitle() : "Quick Meeting")
                .description(request.getDescription())
                .type(MeetingType.INSTANT)
                .status(MeetingStatus.READY)
                .actualStartTime(OffsetDateTime.now())
                .build();

        meeting = meetingRepository.save(meeting);

        // Register host as a participant immediately (ADMITTED, HOST role)
        addParticipantToDatabase(meeting, host, ParticipantRole.HOST, WaitingRoomStatus.ADMITTED);

        // Generate LiveKit token for host — they bypass the greenroom
        String token = liveKitService.generateToken(
                meetingCode,
                String.valueOf(host.getId()),
                host.getName(),
                buildHostMetadata(),
                true,
                true
        );

        log.info("Instant meeting created: {} by user: {}", meetingCode, host.getEmail());

        return InstantMeetingCreatedResponse.builder()
                .meetingId(meeting.getId())
                .meetingCode(meetingCode)
                .title(meeting.getTitle())
                .hostName(host.getName())
                .type(MeetingType.INSTANT.name())
                .joinUrl(buildJoinUrl(meetingCode))
                .livekitToken(token)
                .livekitUrl(liveKitService.getClientUrl())
                .build();
    }

    /**
     * Create a LATER meeting — saved to the database but not started.
     * The host can start it from the dashboard at any time.
     * No LiveKit token is generated.
     */
    public MeetingCreatedResponse createLaterMeeting(CreateLaterMeetingRequest request) {
        User host = getCurrentUser();
        String meetingCode = generateMeetingCode();

        String title = (request.getTitle() != null && !request.getTitle().isBlank())
                ? request.getTitle()
                : host.getName() + "'s Meeting";

        Meeting meeting = Meeting.builder()
                .meetingCode(meetingCode)
                .host(host)
                .title(title)
                .description(request.getDescription())
                .type(MeetingType.LATER)
                .status(MeetingStatus.READY)
                .build();

        meeting = meetingRepository.save(meeting);

        log.info("Later meeting created: {} by user: {}", meetingCode, host.getEmail());

        return MeetingCreatedResponse.builder()
                .meetingId(meeting.getId())
                .meetingCode(meetingCode)
                .title(title)
                .hostName(host.getName())
                .type(MeetingType.LATER.name())
                .joinUrl(buildJoinUrl(meetingCode))
                .build();
    }

    /**
     * Create a SCHEDULED meeting with a planned start time.
     * Not started yet — the host must click "Start Now" from the dashboard.
     * No LiveKit token is generated.
     */
    public MeetingCreatedResponse createScheduledMeeting(CreateScheduledMeetingRequest request) {
        User host = getCurrentUser();
        String meetingCode = generateMeetingCode();

        String title = (request.getTitle() != null && !request.getTitle().isBlank())
                ? request.getTitle()
                : host.getName() + "'s Meeting";

        Meeting meeting = Meeting.builder()
                .meetingCode(meetingCode)
                .host(host)
                .title(title)
                .description(request.getDescription())
                .type(MeetingType.SCHEDULED)
                .status(MeetingStatus.SCHEDULED)
                .startTime(request.getScheduledStartTime())
                .endTime(request.getScheduledEndTime())
                .build();

        meeting = meetingRepository.save(meeting);

        log.info("Scheduled meeting created: {} by user: {}", meetingCode, host.getEmail());

        return MeetingCreatedResponse.builder()
                .meetingId(meeting.getId())
                .meetingCode(meetingCode)
                .title(title)
                .hostName(host.getName())
                .type(MeetingType.SCHEDULED.name())
                .scheduledStartTime(meeting.getStartTime())
                .joinUrl(buildJoinUrl(meetingCode))
                .build();
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // Meeting lifecycle
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * Start a meeting. Accepts both READY and SCHEDULED status.
     * Called from the dashboard "Start Now" button.
     */
    public void startScheduledMeeting(String meetingCode) {
        Meeting meeting = getMeetingByCode(meetingCode);
        requireHost(meeting);

        if (meeting.getStatus() != MeetingStatus.SCHEDULED && meeting.getStatus() != MeetingStatus.READY) {
            throw new BadRequestException("Meeting cannot be started in its current state");
        }

        meeting.setStatus(MeetingStatus.ACTIVE);
        meeting.setActualStartTime(OffsetDateTime.now());
        meetingRepository.save(meeting);

        log.info("Meeting {} started by host", meetingCode);
    }

    /**
     * Cancel a READY or SCHEDULED meeting. Only the host can do this.
     * Destroys the LiveKit room if it exists.
     */
    public void cancelMeeting(String meetingCode) {
        Meeting meeting = getMeetingByCode(meetingCode);
        requireHost(meeting);

        if (meeting.getStatus() != MeetingStatus.READY && meeting.getStatus() != MeetingStatus.SCHEDULED) {
            throw new BadRequestException("Meeting cannot be canceled in its current state");
        }

        meeting.setStatus(MeetingStatus.CANCELED);
        meetingRepository.save(meeting);

        // Attempt to destroy LiveKit room if it was created
        if (meeting.getLivekitRoomSid() != null) {
            try {
                liveKitService.endRoom(meetingCode);
            } catch (Exception e) {
                log.warn("Could not destroy LiveKit room for canceled meeting {}: {}", meetingCode, e.getMessage());
            }
        }

        log.info("Meeting {} canceled by host", meetingCode);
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
        activeParticipants.forEach(p -> {
            p.setLeftAt(now);
            if (p.getWaitingRoomStatus() == WaitingRoomStatus.PENDING) {
                broadcastToUser(p.getUser().getEmail(), MeetingEventType.MEETING_ENDED,
                        p.getUser().getId(), p.getUser().getName());
            }
        });
        participantRepository.saveAll(activeParticipants);

        log.info("Meeting {} ended. Closed {} active sessions.", meetingCode, activeParticipants.size());
    }

    /**
     * End a meeting triggered by a LiveKit webhook (room_finished event).
     * Unlike {@link #endMeeting(String)}, this does NOT require host authorization.
     * Only transitions ACTIVE → ENDED. Silently ignores meetings already ENDED.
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
        activeParticipants.forEach(p -> {
            p.setLeftAt(now);
            if (p.getWaitingRoomStatus() == WaitingRoomStatus.PENDING) {
                broadcastToUser(p.getUser().getEmail(), MeetingEventType.MEETING_ENDED,
                        p.getUser().getId(), p.getUser().getName());
            }
        });
        participantRepository.saveAll(activeParticipants);

        log.info("Meeting {} ended via webhook. Closed {} active sessions.", meetingCode, activeParticipants.size());
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // Participant management
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * Join a meeting. Handles the waiting room gate.
     * <p>
     * Admission logic (in order):
     * <ol>
     * <li>Meeting must be READY or ACTIVE</li>
     * <li>Idempotent: returns existing active session if the user already
     * joined</li>
     * <li>If access type = "admit_first" (waitingRoomEnabled) AND user is not host
     * → PENDING</li>
     * <li>Otherwise → ADMITTED, token will be issued</li>
     * </ol>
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
                    user.getName(), meetingCode, existing.get().getId());
            return existing.get();
        }

        boolean isHost = meeting.getHost().getId().equals(userId);
        ParticipantRole role = isHost ? ParticipantRole.HOST : ParticipantRole.PARTICIPANT;

        // Waiting room gate: non-host participants must be admitted by the host
        // unless the meeting's access type is "open". The access type lives in the
        // LiveKit room metadata (set via the host controls). When it is unset we
        // default to "admit first", matching the host-controls default.
        WaitingRoomStatus admissionStatus = WaitingRoomStatus.ADMITTED;
        if (!isHost && requiresAdmission(meeting)) {
            admissionStatus = WaitingRoomStatus.PENDING;
        }

        MeetingParticipant participant = addParticipantToDatabase(meeting, user, role, admissionStatus);

        if (admissionStatus == WaitingRoomStatus.PENDING) {
            notifyHostOfWaitingParticipant(meeting, participant);
            log.info("User {} placed in waiting room for meeting {} (participantId: {})",
                    user.getName(), meetingCode, participant.getId());
        } else {
            log.info("User {} joined meeting {} (participantId: {})",
                    user.getName(), meetingCode, participant.getId());
        }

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
        participant.setDisconnectReason("CLIENT_INITIATED");
        participantRepository.save(participant);

        long duration = participant.getJoinedAt() != null
                ? java.time.Duration.between(participant.getJoinedAt(), participant.getLeftAt()).getSeconds()
                : 0;
        log.info("User {} left meeting {} (duration: {}s)", user.getName(), meetingCode, duration);
    }

    /**
     * Handle abrupt disconnect — looks up participant by LiveKit Participant SID.
     */
    public MeetingParticipant handleDisconnect(String livekitParticipantSid, String disconnectReason) {
        return participantRepository.findActiveBySessionId(livekitParticipantSid)
                .map(participant -> {
                    participant.setLeftAt(OffsetDateTime.now());
                    participant.setDisconnectReason(disconnectReason);
                    participantRepository.save(participant);
                    log.info("Participant {} disconnected (SID: {}, reason: {})",
                            participant.getUser().getName(), livekitParticipantSid, disconnectReason);
                    return participant;
                })
                .orElse(null);
    }

    /**
     * Link the LiveKit Participant SID and identity to the participant record.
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
     * Called from the webhook controller on room_started.
     * Transitions READY → ACTIVE (LiveKit room is now live).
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

        broadcastToUser(targetUser.getEmail(), MeetingEventType.PARTICIPANT_ADMITTED,
                targetUserId, targetUser.getName());

        log.info("Host admitted user {} into meeting {}", targetUser.getName(), meetingCode);
    }

    /**
     * Deny a waiting participant entry to the meeting.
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
                targetUserId, targetUser.getName());

        log.info("Host denied user {} entry to meeting {}", targetUser.getName(), meetingCode);
    }

    /**
     * Kick (forcibly remove) an active participant from the LiveKit room.
     */
    public void kickParticipant(String meetingCode, Long targetUserId) {
        Meeting meeting = getMeetingByCode(meetingCode);
        requireHost(meeting);

        String identity = String.valueOf(targetUserId);
        liveKitService.removeParticipant(meetingCode, identity);

        log.info("Host kicked user {} from meeting {}", targetUserId, meetingCode);
    }

    /**
     * Server-side mute a participant's track via the LiveKit API.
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
     */
    public void setSpotlight(String meetingCode, String targetIdentity) {
        Meeting meeting = getMeetingByCode(meetingCode);
        requireHost(meeting);

        String metadata = "{\"spotlight\":\"" + targetIdentity + "\"}";
        liveKitService.updateRoomMetadata(meetingCode, metadata);

        log.info("Host set spotlight on participant '{}' in meeting {}", targetIdentity, meetingCode);
    }

    /**
     * Clear the spotlight.
     */
    public void clearSpotlight(String meetingCode) {
        Meeting meeting = getMeetingByCode(meetingCode);
        requireHost(meeting);

        liveKitService.updateRoomMetadata(meetingCode, "{}");

        log.info("Host cleared spotlight in meeting {}", meetingCode);
    }

    /**
     * Update room metadata (used by HostControlsSidebar for all moderation
     * toggles).
     */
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
     * Persist a chat message in real-time.
     */
    public MeetingChat saveChatMessage(String meetingCode, Long userId, String message) {
        Meeting meeting = getMeetingByCode(meetingCode);
        validateMeetingActive(meeting);

        User sender = getUserById(userId);

        MeetingChat chat = MeetingChat.builder()
                .meeting(meeting)
                .sender(sender)
                .senderName(sender.getName())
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
        List<MeetingParticipant> active = participantRepository.findActiveParticipantsByMeeting(meeting);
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
     * All meetings the current user hosted or participated in.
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
        // READY = instant/later meeting exists in DB; host hasn't connected to LiveKit
        // yet
        // ACTIVE = at least one participant has connected (room_started webhook fired)
        if (meeting.getStatus() != MeetingStatus.ACTIVE && meeting.getStatus() != MeetingStatus.READY) {
            throw new UnauthorizedException("Meeting is not currently joinable");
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

    private String buildHostMetadata() {
        // Minimal metadata for host; language metadata is populated in the token
        // controller
        return "{}";
    }

    /**
     * Determine whether a non-host participant must be admitted by the host before
     * joining. Reads the {@code accessType} from the LiveKit room metadata and
     * defaults to requiring admission ("admit_first") when it is unset, matching
     * the host-controls default.
     */
    private boolean requiresAdmission(Meeting meeting) {
        String accessType = extractAccessType(liveKitService.getRoomMetadata(meeting.getMeetingCode()));
        return !"open".equalsIgnoreCase(accessType);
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

    /**
     * Broadcast a PARTICIPANT_WAITING event to the meeting topic so the host's
     * client shows the participant in the waiting room.
     */
    private void notifyHostOfWaitingParticipant(Meeting meeting, MeetingParticipant participant) {
        MeetingEventMessage event = MeetingEventMessage.builder()
                .type(MeetingEventType.PARTICIPANT_WAITING)
                .userId(participant.getUser().getId())
                .username(participant.getUser().getName())
                .data(meetingMapper.toParticipantResponse(participant))
                .timestamp(OffsetDateTime.now())
                .build();
        messagingTemplate.convertAndSend(
                "/topic/meeting/" + meeting.getMeetingCode() + "/events", event);
    }

    private void broadcastToUser(String userEmail, MeetingEventType type,
            Long userId, String username) {
        MeetingEventMessage event = MeetingEventMessage.builder()
                .type(type)
                .userId(userId)
                .username(username)
                .data(null)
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

    private String buildJoinUrl(String meetingCode) {
        return "/join/" + meetingCode;
    }

    private String generateMeetingCode() {
        StringBuilder code = new StringBuilder(11);
        for (int i = 0; i < 9; i++) {
            if (i > 0 && i % 3 == 0) code.append('-');
            code.append(CODE_CHARS.charAt(SECURE_RANDOM.nextInt(CODE_CHARS.length())));
        }
        return code.toString();
    }
}
