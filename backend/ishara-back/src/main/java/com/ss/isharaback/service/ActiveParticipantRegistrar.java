package com.ss.isharaback.service;

import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.MeetingParticipant;
import com.ss.isharaback.model.User;
import com.ss.isharaback.model.enums.ParticipantRole;
import com.ss.isharaback.model.enums.WaitingRoomStatus;
import com.ss.isharaback.repository.MeetingParticipantRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;

/**
 * Inserts a fresh active {@link MeetingParticipant} row in its own transaction.
 * <p>
 * Runs in {@link Propagation#REQUIRES_NEW} and flushes immediately so that a
 * partial-unique-index violation (concurrent double knock — see the
 * {@code uq_active_participant} index in {@code schema.sql}) surfaces here as a
 * {@code DataIntegrityViolationException} and rolls back <b>only</b> this inner
 * transaction. The caller's transaction stays clean, so it can recover by
 * re-reading the row the winning request committed (idempotent re-join).
 * <p>
 * The referenced meeting must already be committed before calling this (true on
 * the join path, where the meeting was created by an earlier request).
 */
@Component
@RequiredArgsConstructor
public class ActiveParticipantRegistrar {

    private final MeetingParticipantRepository participantRepository;

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public MeetingParticipant register(
            Meeting meeting, User user, ParticipantRole role, WaitingRoomStatus admissionStatus) {
        MeetingParticipant participant = MeetingParticipant.builder()
                .meeting(meeting)
                .user(user)
                .role(role)
                .joinedAt(OffsetDateTime.now())
                .waitingRoomStatus(admissionStatus)
                .build();
        return participantRepository.saveAndFlush(participant);
    }
}
