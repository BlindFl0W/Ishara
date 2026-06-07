package com.ss.isharaback.repository;

import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.MeetingParticipant;
import com.ss.isharaback.model.User;
import com.ss.isharaback.model.enums.WaitingRoomStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface MeetingParticipantRepository extends JpaRepository<MeetingParticipant, Long> {

    // ── Active participant queries ─────────────────────────────────────────────

    @Query("SELECT mp FROM MeetingParticipant mp WHERE mp.meeting = :meeting AND mp.user = :user AND mp.leftAt IS NULL")
    Optional<MeetingParticipant> findActiveParticipant(@Param("meeting") Meeting meeting, @Param("user") User user);

    @Query("SELECT CASE WHEN COUNT(mp) > 0 THEN true ELSE false END FROM MeetingParticipant mp WHERE mp.meeting = :meeting AND mp.user = :user AND mp.leftAt IS NULL")
    boolean hasActiveSession(@Param("meeting") Meeting meeting, @Param("user") User user);

    @Query("SELECT mp FROM MeetingParticipant mp WHERE mp.meeting = :meeting AND mp.leftAt IS NULL")
    List<MeetingParticipant> findActiveParticipantsByMeeting(@Param("meeting") Meeting meeting);

    @Query("SELECT COUNT(mp) FROM MeetingParticipant mp WHERE mp.meeting = :meeting AND mp.leftAt IS NULL")
    long countActiveParticipantsByMeeting(@Param("meeting") Meeting meeting);

    // ── Count queries ─────────────────────────────────────────────────────────

    @Query("SELECT COUNT(mp) FROM MeetingParticipant mp WHERE mp.meeting = :meeting")
    long countAllParticipantsByMeeting(@Param("meeting") Meeting meeting);

    @Query("SELECT COUNT(DISTINCT mp.user) FROM MeetingParticipant mp WHERE mp.meeting = :meeting")
    long countDistinctUsersByMeeting(@Param("meeting") Meeting meeting);

    // ── Lookup by LiveKit identifiers ─────────────────────────────────────────

    /** Find active participant by LiveKit Participant SID (used in webhook disconnect handler). */
    @Query("SELECT mp FROM MeetingParticipant mp WHERE mp.livekitParticipantSid = :sid AND mp.leftAt IS NULL")
    Optional<MeetingParticipant> findActiveBySessionId(@Param("sid") String sid);

    /** Find active participant by LiveKit identity (= userId string) within a meeting. */
    @Query("SELECT mp FROM MeetingParticipant mp WHERE mp.meeting = :meeting AND mp.livekitIdentity = :identity AND mp.leftAt IS NULL")
    Optional<MeetingParticipant> findActiveParticipantByIdentity(@Param("meeting") Meeting meeting, @Param("identity") String identity);

    // ── Waiting room queries ──────────────────────────────────────────────────

    /** Returns all participants currently waiting for host admission (PENDING status). */
    @Query("SELECT mp FROM MeetingParticipant mp WHERE mp.meeting = :meeting AND mp.waitingRoomStatus = :status AND mp.leftAt IS NULL")
    List<MeetingParticipant> findByMeetingAndWaitingRoomStatus(
            @Param("meeting") Meeting meeting,
            @Param("status") WaitingRoomStatus status);

    // ── User sessions ─────────────────────────────────────────────────────────

    @Query("SELECT mp FROM MeetingParticipant mp WHERE mp.user = :user AND mp.leftAt IS NULL")
    List<MeetingParticipant> findAllActiveSessionsByUser(@Param("user") User user);
}
