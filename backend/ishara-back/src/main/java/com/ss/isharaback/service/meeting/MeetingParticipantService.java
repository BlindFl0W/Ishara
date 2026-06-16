package com.ss.isharaback.service.meeting;

import com.ss.isharaback.dto.meeting.KnockMeetingResponse;
import com.ss.isharaback.model.enums.KnockStatus;
import com.ss.isharaback.exception.BadRequestException;
import com.ss.isharaback.exception.ResourceNotFoundException;
import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.MeetingParticipant;
import com.ss.isharaback.model.User;
import com.ss.isharaback.model.enums.*;
import com.ss.isharaback.repository.MeetingParticipantRepository;
import com.ss.isharaback.service.ActiveParticipantRegistrar;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;

/**
 * The join / waiting-room handshake and participant-session lifecycle: knock,
 * cancel-knock, join (REST resolver + webhook), host admit/deny, sticky re-admission,
 * deny cooldown, and the LiveKit session-row updates (disconnect, SID linking). Split
 * out of the former {@code MeetingService} god class.
 */
@Service
@RequiredArgsConstructor
@Slf4j
@Transactional
public class MeetingParticipantService {

    private final MeetingParticipantRepository participantRepository;
    private final ActiveParticipantRegistrar participantRegistrar;
    private final MeetingAccess access;
    private final MeetingEventPublisher eventPublisher;
    private final ParticipantTokenFactory tokenFactory;

    /** After this many denials, a participant is temporarily blocked from knocking. */
    private static final int DENY_LIMIT = 3;
    /** How long the block lasts once the deny limit is reached. */
    private static final Duration DENY_COOLDOWN = Duration.ofMinutes(5);

    // ═══════════════════════════════════════════════════════════════════════════
    // Join handshake
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * Knock to join a meeting — the single HTTP entry point for the join handshake.
     * Performs all validation synchronously and returns a {@link KnockMeetingResponse}
     * describing the outcome. When the host later admits a WAITING knocker, the token is
     * pushed over the WebSocket (see {@link #admitParticipant}) rather than fetched again
     * over HTTP.
     * <p>
     * Resolution order:
     * <ol>
     * <li>Meeting ENDED/CANCELED → {@code ENDED}</li>
     * <li>Non-host past the deny cooldown → {@code BLOCKED} (+ retryAfterSeconds)</li>
     * <li>Non-host, meeting READY, host not connected yet → {@code WAITING_FOR_HOST}</li>
     * <li>Otherwise register via {@link #joinMeeting}: ADMITTED → {@code JOINED} (+token),
     * PENDING → {@code WAITING} (host notified)</li>
     * </ol>
     */
    public KnockMeetingResponse knock(String meetingCode) {
        User user = access.getCurrentUser();
        Meeting meeting = access.getMeetingByCode(meetingCode);

        // 1. Meeting is over — never reaches validateMeetingActive's generic error.
        if (meeting.getStatus() == MeetingStatus.ENDED || meeting.getStatus() == MeetingStatus.CANCELED) {
            return KnockMeetingResponse.builder().status(KnockStatus.ENDED).isHost(false).build();
        }

        boolean isHost = meeting.getHost().getId().equals(user.getId());

        // 2. Deny cooldown (non-host only).
        if (!isHost) {
            Optional<OffsetDateTime> cooldownUntil = getDenyCooldownUntil(meeting, user);
            if (cooldownUntil.isPresent()) {
                long secs = Duration.between(OffsetDateTime.now(), cooldownUntil.get()).getSeconds();
                log.info("User {} is blocked from meeting {} for {}s after repeated denials",
                        user.getName(), meetingCode, secs);
                return KnockMeetingResponse.builder()
                        .status(KnockStatus.BLOCKED)
                        .isHost(false)
                        .retryAfterSeconds((int) Math.max(secs, 0))
                        .build();
            }
        }

        // 3. Host-join-first: a non-host who knocks a READY meeting before the host has
        // connected waits for the host. MEETING_STARTED releases them (no polling).
        if (!isHost && meeting.getStatus() == MeetingStatus.READY) {
            boolean hostHasJoined = participantRepository
                    .findActiveParticipant(meeting, meeting.getHost())
                    .isPresent();
            if (!hostHasJoined) {
                log.info("User {} is waiting for host to start meeting {}", user.getName(), meetingCode);
                return KnockMeetingResponse.builder().status(KnockStatus.WAITING_FOR_HOST).isHost(false).build();
            }
        }

        // 4. Register the participant — joinMeeting applies sticky re-admit and the
        // waiting-room gate. Pass the already-loaded entities (no re-fetch).
        MeetingParticipant participant = joinMeeting(meeting, user);

        if (participant.getWaitingRoomStatus() == WaitingRoomStatus.PENDING) {
            // joinMeeting already notified the host.
            return KnockMeetingResponse.builder().status(KnockStatus.WAITING).isHost(false).build();
        }

        // ADMITTED — issue a role-appropriate token.
        return tokenFactory.buildJoinedResponse(meeting, user, isHost);
    }

    /**
     * Cancel a knock — invoked when a waiting participant clicks Leave. Closes their
     * PENDING row and broadcasts {@code KNOCK_CANCELED} so the host drops them from the
     * waiting list. Idempotent no-op when there is no pending row (e.g. WAITING_FOR_HOST,
     * where no row was created yet).
     */
    public void cancelKnock(String meetingCode) {
        User user = access.getCurrentUser();
        Meeting meeting = access.getMeetingByCode(meetingCode);

        participantRepository.findActiveParticipant(meeting, user).ifPresent(participant -> {
            if (participant.getWaitingRoomStatus() != WaitingRoomStatus.PENDING) {
                return;
            }
            participant.setLeftAt(OffsetDateTime.now());
            participant.setDisconnectReason(DisconnectReason.LEFT_WAITING.name());
            participantRepository.save(participant);

            eventPublisher.broadcastKnockCanceled(meetingCode, user);

            log.info("User {} canceled their knock for meeting {}", user.getName(), meetingCode);
        });
    }

    /**
     * Resolver overload used by the LiveKit {@code participant_joined} webhook — loads
     * the entities then delegates to {@link #joinMeeting(Meeting, User)}.
     */
    public MeetingParticipant joinMeeting(String meetingCode, Long userId) {
        return joinMeeting(access.getMeetingByCode(meetingCode), access.getUserById(userId));
    }

    /**
     * Register/re-activate a participant against already-resolved entities. Handles the
     * waiting-room gate.
     * <ol>
     * <li>Meeting must be READY or ACTIVE</li>
     * <li>Idempotent: returns existing active session if the user already joined</li>
     * <li>If access type requires admission AND user is not host → PENDING</li>
     * <li>Otherwise → ADMITTED, token will be issued</li>
     * </ol>
     */
    MeetingParticipant joinMeeting(Meeting meeting, User user) {
        String meetingCode = meeting.getMeetingCode();
        access.validateMeetingActive(meeting);

        // Idempotent: return existing active session (e.g. host re-joining or page refresh)
        var existing = participantRepository.findActiveParticipant(meeting, user);
        if (existing.isPresent()) {
            log.info("User {} re-joined meeting {} (existing participantId: {})",
                    user.getName(), meetingCode, existing.get().getId());
            return existing.get();
        }

        boolean isHost = meeting.getHost().getId().equals(user.getId());
        ParticipantRole role = isHost ? ParticipantRole.HOST : ParticipantRole.PARTICIPANT;

        // Waiting room gate: non-host participants must be admitted by the host unless
        // the meeting's access type is "open" (persisted on the meeting; defaults to
        // "admit_first").
        //
        // Sticky admission: once admitted, any rejoin during the meeting's lifetime
        // (reload, dropped connection, leave + return) skips the knock and does not
        // re-notify the host — unless the user was kicked (HOST_KICKED), who must
        // re-knock. DENIED rows are excluded by status and fall through to the gate.
        WaitingRoomStatus admissionStatus = WaitingRoomStatus.ADMITTED;
        if (!isHost && requiresAdmission(meeting) && !wasPreviouslyAdmitted(meeting, user)) {
            admissionStatus = WaitingRoomStatus.PENDING;
        }

        MeetingParticipant participant;
        try {
            participant = participantRegistrar.register(meeting, user, role, admissionStatus);
        } catch (DataIntegrityViolationException e) {
            // Concurrent knock (double-click) inserted the active row first and the
            // uq_active_participant index rejected ours. Treat as an idempotent re-join:
            // return the row the winning request committed.
            log.info("Concurrent join for user {} in meeting {} — returning existing active session",
                    user.getName(), meetingCode);
            return participantRepository.findActiveParticipant(meeting, user)
                    .orElseThrow(() -> e);
        }

        if (admissionStatus == WaitingRoomStatus.PENDING) {
            eventPublisher.notifyHostOfWaitingParticipant(meeting, participant);
            log.info("User {} placed in waiting room for meeting {} (participantId: {})",
                    user.getName(), meetingCode, participant.getId());
        } else {
            log.info("User {} joined meeting {} (participantId: {})",
                    user.getName(), meetingCode, participant.getId());
        }

        return participant;
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // Host waiting-room actions
    // ═══════════════════════════════════════════════════════════════════════════

    /** Admit a waiting participant into the meeting. */
    public void admitParticipant(String meetingCode, Long targetUserId) {
        HostWaiterContext ctx = requireHostThenFindWaiter(meetingCode, targetUserId);
        access.validateMeetingActive(ctx.meeting());   // never mint a token for an ENDED/CANCELED meeting

        if (ctx.participant().getWaitingRoomStatus() != WaitingRoomStatus.PENDING) {
            throw new BadRequestException("Participant is not in PENDING state");
        }

        admitWaiter(ctx.meeting(), ctx.participant());
    }

    /** Deny a waiting participant entry to the meeting. */
    public void denyParticipant(String meetingCode, Long targetUserId) {
        HostWaiterContext ctx = requireHostThenFindWaiter(meetingCode, targetUserId);
        denyWaiter(ctx.participant());
    }

    /**
     * Admit every participant currently waiting on the meeting in one shot. The caller
     * must have already loaded the meeting and verified the host (e.g. the access-type
     * switch to OPEN, or {@link #resolveAllWaiting}). No-op when nobody is waiting.
     */
    public void admitAllPending(Meeting meeting) {
        for (MeetingParticipant participant : participantRepository.findPendingParticipants(meeting)) {
            admitWaiter(meeting, participant);
        }
    }

    /**
     * Resolve the entire waiting room in a single call: admit everyone ({@code admit=true})
     * or deny everyone ({@code admit=false}). Replaces the per-waiter request fan-out from
     * the host UI.
     */
    public void resolveAllWaiting(String meetingCode, boolean admit) {
        Meeting meeting = access.getMeetingByCode(meetingCode);
        access.requireHost(meeting);

        if (admit) {
            access.validateMeetingActive(meeting);   // never mint tokens for an ENDED/CANCELED meeting
            admitAllPending(meeting);
        } else {
            for (MeetingParticipant participant : participantRepository.findPendingParticipants(meeting)) {
                denyWaiter(participant);
            }
        }
    }

    /**
     * Flip a PENDING participant to ADMITTED and push the join token over the socket so
     * the joiner enters without a second HTTP request. A waiting (admitted) user is never
     * the host, so isHost = false.
     */
    private void admitWaiter(Meeting meeting, MeetingParticipant participant) {
        User target = participant.getUser();
        participant.setWaitingRoomStatus(WaitingRoomStatus.ADMITTED);
        participantRepository.save(participant);

        KnockMeetingResponse joinPayload = tokenFactory.buildJoinedResponse(meeting, target, false);
        eventPublisher.broadcastToUser(target.getEmail(), MeetingEventType.PARTICIPANT_ADMITTED,
                target.getId(), target.getName(), joinPayload);

        log.info("Admitted user {} into meeting {}", target.getName(), meeting.getMeetingCode());
    }

    /** Flip a waiting participant to DENIED, close their row, and notify them over the socket. */
    private void denyWaiter(MeetingParticipant participant) {
        User target = participant.getUser();
        participant.setWaitingRoomStatus(WaitingRoomStatus.DENIED);
        participant.setLeftAt(OffsetDateTime.now());
        participant.setDisconnectReason(DisconnectReason.HOST_DENIED.name());
        participantRepository.save(participant);

        eventPublisher.broadcastToUser(target.getEmail(), MeetingEventType.PARTICIPANT_DENIED,
                target.getId(), target.getName());

        log.info("Denied user {} entry to meeting {}", target.getName(), participant.getMeeting().getMeetingCode());
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // LiveKit session sync (webhook)
    // ═══════════════════════════════════════════════════════════════════════════

    /** Handle abrupt disconnect — looks up participant by LiveKit Participant SID. */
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

    /** Link the LiveKit Participant SID to the participant record. */
    public void setLivekitParticipantInfo(Long participantId, String livekitSid) {
        MeetingParticipant participant = participantRepository.findById(participantId)
                .orElseThrow(() -> new ResourceNotFoundException("Participant not found"));
        participant.setLivekitParticipantSid(livekitSid);
        participantRepository.save(participant);
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // Helpers
    // ═══════════════════════════════════════════════════════════════════════════

    /** Resolved entities for a host action targeting a waiting-room participant. */
    private record HostWaiterContext(Meeting meeting, User target, MeetingParticipant participant) {}

    /**
     * Shared preamble for host waiting-room actions ({@link #admitParticipant} /
     * {@link #denyParticipant}): load the meeting, enforce host authorization, resolve
     * the target user, and fetch their active participant row.
     */
    private HostWaiterContext requireHostThenFindWaiter(String meetingCode, Long targetUserId) {
        Meeting meeting = access.getMeetingByCode(meetingCode);
        access.requireHost(meeting);
        User target = access.getUserById(targetUserId);
        MeetingParticipant participant = participantRepository
                .findActiveParticipant(meeting, target)
                .orElseThrow(() -> new ResourceNotFoundException("Participant not in waiting room"));
        return new HostWaiterContext(meeting, target, participant);
    }

    /**
     * Determine whether a non-host participant must be admitted by the host before
     * joining. Reads the {@code accessType} persisted on the meeting (updated via the
     * dedicated access-type endpoint); defaults to requiring admission ({@code ADMIT_FIRST}).
     * No LiveKit round-trip on the join hot path.
     */
    private boolean requiresAdmission(Meeting meeting) {
        return meeting.getAccessType() != MeetingAccessType.OPEN;
    }

    /**
     * Sticky-admission check: true when the most recent participant row for this
     * (meeting, user) is ADMITTED and the user was not kicked. Kicked users (HOST_KICKED)
     * must re-knock; DENIED rows are not ADMITTED so they fall through.
     */
    private boolean wasPreviouslyAdmitted(Meeting meeting, User user) {
        return participantRepository
                .findFirstByMeetingAndUserOrderByJoinedAtDesc(meeting, user)
                .map(row -> row.getWaitingRoomStatus() == WaitingRoomStatus.ADMITTED
                        && !DisconnectReason.HOST_KICKED.name().equals(row.getDisconnectReason()))
                .orElse(false);
    }

    /**
     * Deny cooldown: once a user has been denied {@link #DENY_LIMIT} times for a meeting,
     * they are blocked for {@link #DENY_COOLDOWN} measured from the most recent denial.
     * Returns the instant the block lifts, or empty if not blocked.
     */
    private Optional<OffsetDateTime> getDenyCooldownUntil(Meeting meeting, User user) {
        List<MeetingParticipant> denials = participantRepository
                .findByMeetingAndUserAndWaitingRoomStatusOrderByLeftAtDesc(
                        meeting, user, WaitingRoomStatus.DENIED);
        if (denials.size() < DENY_LIMIT) {
            return Optional.empty();
        }
        OffsetDateTime lastDenial = denials.getFirst().getLeftAt();
        if (lastDenial == null) {
            return Optional.empty();
        }
        OffsetDateTime until = lastDenial.plus(DENY_COOLDOWN);
        return until.isAfter(OffsetDateTime.now()) ? Optional.of(until) : Optional.empty();
    }
}
