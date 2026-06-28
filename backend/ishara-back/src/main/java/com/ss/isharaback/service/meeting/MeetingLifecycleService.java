package com.ss.isharaback.service.meeting;

import com.ss.isharaback.dto.meeting.CreateInstantMeetingRequest;
import com.ss.isharaback.dto.meeting.CreateLaterMeetingRequest;
import com.ss.isharaback.dto.meeting.CreateScheduledMeetingRequest;
import com.ss.isharaback.dto.meeting.InstantMeetingCreatedResponse;
import com.ss.isharaback.dto.meeting.KnockMeetingResponse;
import com.ss.isharaback.dto.meeting.MeetingCreatedResponse;
import com.ss.isharaback.exception.BadRequestException;
import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.MeetingParticipant;
import com.ss.isharaback.model.User;
import com.ss.isharaback.model.enums.MeetingEventType;
import com.ss.isharaback.model.enums.MeetingStatus;
import com.ss.isharaback.model.enums.MeetingType;
import com.ss.isharaback.model.enums.ParticipantRole;
import com.ss.isharaback.model.enums.WaitingRoomStatus;
import com.ss.isharaback.repository.MeetingParticipantRepository;
import com.ss.isharaback.repository.MeetingRepository;
import com.ss.isharaback.service.GoogleCalendarService;
import com.ss.isharaback.service.LiveKitService;
import com.ss.isharaback.service.summary.SummaryDispatchService;
import com.ss.isharaback.service.email.EmailService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;

/**
 * Meeting lifecycle: creation (instant/later/scheduled), start, cancel, end (host and
 * webhook), and the LiveKit room-started → ACTIVE transition. Split out of the former
 * {@code MeetingService} god class.
 */
@Service
@RequiredArgsConstructor
@Slf4j
@Transactional
public class MeetingLifecycleService {

    private final MeetingRepository meetingRepository;
    private final MeetingParticipantRepository participantRepository;
    private final LiveKitService liveKitService;
    private final MeetingAccess access;
    private final MeetingEventPublisher eventPublisher;
    private final ParticipantTokenFactory tokenFactory;
    private final SummaryDispatchService summaryDispatchService;
    private final GoogleCalendarService googleCalendarService;
    private final EmailService emailService;

    @Value("${app.frontend-base-url:http://localhost:5173}")
    private String frontendBaseUrl;

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final String CODE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

    // ═══════════════════════════════════════════════════════════════════════════
    // Creation
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * Create an INSTANT meeting that starts immediately. Generates a LiveKit token for
     * the host so they can skip the greenroom and connect directly to the room.
     */
    public InstantMeetingCreatedResponse createInstantMeeting(CreateInstantMeetingRequest request) {
        User host = access.getCurrentUser();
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

        // Register host as a participant immediately (ADMITTED, HOST role).
        addParticipantToDatabase(meeting, host);

        // Generate LiveKit token for host — they bypass the greenroom. Carry the host's
        // language prefs in the token metadata, same as the knock/admit path.
        ParticipantTokenFactory.LanguagePrefs prefs = tokenFactory.languagePrefs(host);
        String token = tokenFactory.mintToken(meetingCode, host, true, prefs);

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
                .signLanguageCode(prefs.signLanguageCode())
                .captionLanguageCode(prefs.captionLanguageCode())
                .build();
    }

    /**
     * Create a LATER meeting — saved to the database but not started. The host can start
     * it from the dashboard at any time. No LiveKit token is generated.
     */
    public MeetingCreatedResponse createLaterMeeting(CreateLaterMeetingRequest request) {
        User host = access.getCurrentUser();
        String meetingCode = generateMeetingCode();

        String title = resolveTitle(request.getTitle(), host);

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
     * Create a SCHEDULED meeting with a planned start time. Not started yet — the host
     * must click "Start Now" from the dashboard. No LiveKit token is generated.
     */
    public MeetingCreatedResponse createScheduledMeeting(CreateScheduledMeetingRequest request) {
        User host = access.getCurrentUser();
        String meetingCode = generateMeetingCode();

        String title = resolveTitle(request.getTitle(), host);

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

        // Ensure the host is included in the attendees list.
        List<String> allAttendees = new ArrayList<>();
        if (request.getAttendeeEmails() != null) {
            allAttendees.addAll(request.getAttendeeEmails());
        }
        if (host.getEmail() != null && !host.getEmail().isBlank() && !allAttendees.contains(host.getEmail())) {
            allAttendees.add(host.getEmail());
        }

        // Best-effort Google Calendar sync — never fail the meeting on a Calendar error.
        if (request.isAddToGoogleCalendar()) {
            GoogleCalendarService.GoogleEventResult result =
                    googleCalendarService.createEventForMeeting(host, meeting, allAttendees);
            if (result != null) {
                meeting.setGoogleEventId(result.eventId());
                meeting.setGoogleEventLink(result.htmlLink());
                meeting = meetingRepository.save(meeting);
            }
        }

        // Best-effort: email attendees a meeting invite regardless of Calendar sync.
        if (!allAttendees.isEmpty()) {
            String joinUrl = frontendBaseUrl + "/meeting/" + meetingCode;
            String scheduledAt = meeting.getStartTime() != null
                    ? meeting.getStartTime().toString() : "TBD";
            emailService.sendMeetingInviteEmails(
                    allAttendees, host.getName(), title, scheduledAt, joinUrl);
        }

        log.info("Scheduled meeting created: {} by user: {}", meetingCode, host.getEmail());

        return MeetingCreatedResponse.builder()
                .meetingId(meeting.getId())
                .meetingCode(meetingCode)
                .title(title)
                .hostName(host.getName())
                .type(MeetingType.SCHEDULED.name())
                .scheduledStartTime(meeting.getStartTime())
                .joinUrl(buildJoinUrl(meetingCode))
                .googleEventId(meeting.getGoogleEventId())
                .build();
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // Lifecycle transitions
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * Start a meeting and hand the host their LiveKit token. Normalizes a SCHEDULED
     * meeting to READY so participants can knock, but does NOT set ACTIVE — the
     * READY → ACTIVE transition (and the MEETING_STARTED broadcast that releases
     * WAITING_FOR_HOST clients) happens when the host actually connects to LiveKit
     * ({@code room_started} webhook → {@link #activateMeeting}). The host participant
     * row and {@code actualStartTime} are likewise created on connect, keeping the
     * host-join-first gate intact.
     */
    public KnockMeetingResponse startMeeting(String meetingCode) {
        User host = access.getCurrentUser();
        Meeting meeting = access.getMeetingByCode(meetingCode);
        access.requireHost(meeting);

        if (meeting.getStatus() == MeetingStatus.ENDED
                || meeting.getStatus() == MeetingStatus.CANCELED) {
            throw new BadRequestException("Meeting cannot be started in its current state");
        }

        // Normalize a scheduled meeting so participants can knock. Do NOT set ACTIVE —
        // that happens when the host actually connects (room_started → activateMeeting),
        // which is what releases WAITING_FOR_HOST clients exactly once.
        if (meeting.getStatus() == MeetingStatus.SCHEDULED) {
            meeting.setStatus(MeetingStatus.READY);
            meetingRepository.save(meeting);
        }

        // Register host as a participant immediately (ADMITTED, HOST role).
        addParticipantToDatabase(meeting, host);

        log.info("Host obtained start token for meeting {}", meetingCode);
        return tokenFactory.buildJoinedResponse(meeting, host, true);
    }

    /**
     * Cancel a READY or SCHEDULED meeting. Only the host can do this. Destroys the
     * LiveKit room if it exists.
     */
    public void cancelMeeting(String meetingCode) {
        Meeting meeting = access.getMeetingByCode(meetingCode);
        access.requireHost(meeting);

        if (meeting.getStatus() != MeetingStatus.READY && meeting.getStatus() != MeetingStatus.SCHEDULED) {
            throw new BadRequestException("Meeting cannot be canceled in its current state");
        }

        meeting.setStatus(MeetingStatus.CANCELED);
        meetingRepository.save(meeting);

        // Best-effort: remove the linked Google Calendar event.
        if (meeting.getGoogleEventId() != null) {
            googleCalendarService.deleteEventForMeeting(meeting.getHost(), meeting);
        }

        // Attempt to destroy LiveKit room if it was created.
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
     * End a meeting. Only the host can do this. Closes all active participant sessions
     * and tears down the LiveKit room (this service owns teardown — the controller no
     * longer calls {@code endRoom}).
     */
    public void endMeeting(String meetingCode) {
        Meeting meeting = access.getMeetingByCode(meetingCode);
        access.requireHost(meeting);

        meeting.setStatus(MeetingStatus.ENDED);
        meeting.setActualEndTime(OffsetDateTime.now());
        meetingRepository.save(meeting);

        closeActiveParticipants(meeting);

        // If summarization was enabled, assemble the transcript and enqueue the job (after commit).
        summaryDispatchService.onMeetingEnded(meeting);

        // Own the LiveKit teardown here (mirrors cancelMeeting) so the controller can't
        // forget and both teardown paths behave identically. Guarded so a LiveKit hiccup
        // can't roll back the DB end. endRoom triggers room_finished →
        // endMeetingFromWebhook, which is a no-op since status is already ENDED.
        if (meeting.getLivekitRoomSid() != null) {
            try {
                liveKitService.endRoom(meetingCode);
            } catch (Exception e) {
                log.warn("Could not destroy LiveKit room for ended meeting {}: {}", meetingCode, e.getMessage());
            }
        }

        log.info("Meeting {} ended by host", meetingCode);
    }

    /**
     * End a meeting triggered by a LiveKit webhook (room_finished event). Unlike
     * {@link #endMeeting(String)}, this does NOT require host authorization. Only
     * transitions ACTIVE → ENDED. Silently ignores meetings already ENDED.
     */
    public void endMeetingFromWebhook(String meetingCode) {
        Meeting meeting = access.getMeetingByCode(meetingCode);

        if (meeting.getStatus() != MeetingStatus.ACTIVE) {
            log.debug("Webhook: Meeting {} is already {} — skipping endMeetingFromWebhook",
                    meetingCode, meeting.getStatus());
            return;
        }

        meeting.setStatus(MeetingStatus.ENDED);
        meeting.setActualEndTime(OffsetDateTime.now());
        meetingRepository.save(meeting);

        closeActiveParticipants(meeting);

        // If summarization was enabled, assemble the transcript and enqueue the job (after commit).
        summaryDispatchService.onMeetingEnded(meeting);

        log.info("Meeting {} ended via webhook", meetingCode);
    }

    /**
     * Save the LiveKit room SID to the Meeting record and transition it to ACTIVE.
     * Called from the webhook controller on room_started (the host has connected). The
     * SID is persisted regardless; the status transition + MEETING_STARTED broadcast are
     * delegated to {@link #activateMeeting} so they happen exactly once and never
     * resurrect an ended meeting.
     */
    public void saveLivekitRoomSid(String meetingCode, String livekitRoomSid) {
        Meeting meeting = access.getMeetingByCode(meetingCode);
        meeting.setLivekitRoomSid(livekitRoomSid);
        meetingRepository.save(meeting);
        activateMeeting(meeting);
    }

    /**
     * Transition a meeting to ACTIVE and release WAITING_FOR_HOST clients exactly once.
     * No-op when already ACTIVE, and refuses to transition out of a terminal
     * ENDED/CANCELED state — so a late or duplicate room_started webhook cannot resurrect
     * a finished meeting.
     */
    private void activateMeeting(Meeting meeting) {
        if (meeting.getStatus() == MeetingStatus.ACTIVE) {
            return;
        }
        if (meeting.getStatus() == MeetingStatus.ENDED
                || meeting.getStatus() == MeetingStatus.CANCELED) {
            return;
        }

        meeting.setStatus(MeetingStatus.ACTIVE);
        if (meeting.getActualStartTime() == null) {
            meeting.setActualStartTime(OffsetDateTime.now());
        }
        meetingRepository.save(meeting);

        eventPublisher.broadcastMeetingStarted(meeting.getMeetingCode());
        log.info("Meeting {} is now ACTIVE — broadcast MEETING_STARTED", meeting.getMeetingCode());
    }

    /**
     * Close every still-active session for a meeting: stamp {@code leftAt} and, for
     * anyone still PENDING in the waiting room, notify them the meeting ended. Shared by
     * {@link #endMeeting} and {@link #endMeetingFromWebhook}.
     */
    private void closeActiveParticipants(Meeting meeting) {
        List<MeetingParticipant> active = participantRepository.findActiveParticipantsByMeeting(meeting);
        OffsetDateTime now = OffsetDateTime.now();
        active.forEach(p -> {
            p.setLeftAt(now);
            if (p.getWaitingRoomStatus() == WaitingRoomStatus.PENDING) {
                eventPublisher.broadcastToUser(p.getUser().getEmail(), MeetingEventType.MEETING_ENDED,
                        p.getUser().getId(), p.getUser().getName());
            }
        });
        participantRepository.saveAll(active);
        log.info("Closed {} active session(s) for meeting {}", active.size(), meeting.getMeetingCode());
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // Helpers
    // ═══════════════════════════════════════════════════════════════════════════

    private void addParticipantToDatabase(Meeting meeting, User user) {
        // Idempotent: an instant host already has an ADMITTED row from createInstantMeeting,
        // and a reconnecting host may still have an open session, so don't insert a second
        // active row — the uq_active_participant partial index would reject it (500).
        if (participantRepository.findActiveParticipant(meeting, user).isPresent()) {
            return;
        }
        MeetingParticipant participant = MeetingParticipant.builder()
                .meeting(meeting)
                .user(user)
                .role(ParticipantRole.HOST)
                .joinedAt(OffsetDateTime.now())
                .waitingRoomStatus(WaitingRoomStatus.ADMITTED)
                .build();
        participantRepository.save(participant);
    }

    /** Default a blank/absent meeting title to "<host>'s Meeting". */
    private String resolveTitle(String requestedTitle, User host) {
        return (requestedTitle != null && !requestedTitle.isBlank())
                ? requestedTitle
                : host.getName() + "'s Meeting";
    }

    private String buildJoinUrl(String meetingCode) {
        return "/join/" + meetingCode;
    }

    private String generateMeetingCode() {
        for (int attempt = 0; attempt < 5; attempt++) {
            String code = randomMeetingCode();
            if (!meetingRepository.existsByMeetingCode(code)) {
                return code;
            }
            log.warn("Meeting code collision on '{}' (attempt {}), regenerating", code, attempt + 1);
        }
        throw new IllegalStateException("Could not generate a unique meeting code after 5 attempts");
    }

    private String randomMeetingCode() {
        StringBuilder code = new StringBuilder(11);
        for (int i = 0; i < 9; i++) {
            if (i > 0 && i % 3 == 0) code.append('-');
            code.append(CODE_CHARS.charAt(SECURE_RANDOM.nextInt(CODE_CHARS.length())));
        }
        return code.toString();
    }
}
