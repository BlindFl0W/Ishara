package com.ss.isharaback.repository;

import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.MeetingParticipant;
import com.ss.isharaback.model.User;
import com.ss.isharaback.model.enums.WaitingRoomStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

@Repository
public interface MeetingParticipantRepository extends JpaRepository<MeetingParticipant, Long> {

    @Query("SELECT mp FROM MeetingParticipant mp WHERE mp.meeting = :meeting AND mp.user = :user AND mp.leftAt IS NULL")
    Optional<MeetingParticipant> findActiveParticipant(@Param("meeting") Meeting meeting, @Param("user") User user);

    @Query("SELECT mp FROM MeetingParticipant mp WHERE mp.meeting = :meeting AND mp.leftAt IS NULL")
    List<MeetingParticipant> findActiveParticipantsByMeeting(@Param("meeting") Meeting meeting);

    /**
     * Active participants still waiting for admission. Drives the bulk "resolve all"
     * action and the auto-admit when the host switches the meeting to OPEN.
     */
    @Query("SELECT mp FROM MeetingParticipant mp WHERE mp.meeting = :meeting "
            + "AND mp.waitingRoomStatus = com.ss.isharaback.model.enums.WaitingRoomStatus.PENDING "
            + "AND mp.leftAt IS NULL")
    List<MeetingParticipant> findPendingParticipants(@Param("meeting") Meeting meeting);

    /**
     * Active-participant counts for several meetings at once, keyed by meeting id.
     * Each row is {@code [meetingId (Long), count (Long)]}. Replaces the per-meeting
     * count loop in {@code getUserMeetings} (kills the N+1).
     */
    @Query("SELECT mp.meeting.id, COUNT(mp) FROM MeetingParticipant mp "
            + "WHERE mp.meeting.id IN :meetingIds AND mp.leftAt IS NULL GROUP BY mp.meeting.id")
    List<Object[]> countActiveParticipantsGrouped(@Param("meetingIds") Collection<Long> meetingIds);

    /**
     * Distinct-user counts for several meetings at once, keyed by meeting id.
     * Each row is {@code [meetingId (Long), count (Long)]}. Used for ENDED meetings,
     * where attendance is the distinct head-count across the whole session.
     */
    @Query("SELECT mp.meeting.id, COUNT(DISTINCT mp.user) FROM MeetingParticipant mp "
            + "WHERE mp.meeting.id IN :meetingIds GROUP BY mp.meeting.id")
    List<Object[]> countDistinctUsersGrouped(@Param("meetingIds") Collection<Long> meetingIds);

    // ── Lookup by LiveKit identifiers ─────────────────────────────────────────

    /** Find active participant by LiveKit Participant SID (used in webhook disconnect handler). */
    @Query("SELECT mp FROM MeetingParticipant mp WHERE mp.livekitParticipantSid = :sid AND mp.leftAt IS NULL")
    Optional<MeetingParticipant> findActiveBySessionId(@Param("sid") String sid);

    /**
     * Most recent participant row for a (meeting, user) pair, regardless of whether
     * the session is still active. Drives sticky re-admission: if the latest row is
     * ADMITTED (and not HOST_KICKED), the user re-joins without re-knocking.
     */
    Optional<MeetingParticipant> findFirstByMeetingAndUserOrderByJoinedAtDesc(Meeting meeting, User user);

    /**
     * All DENIED rows for a (meeting, user) pair, newest denial first. Drives the
     * deny cooldown (N denials → temporary block).
     */
    List<MeetingParticipant> findByMeetingAndUserAndWaitingRoomStatusOrderByLeftAtDesc(
            Meeting meeting, User user, WaitingRoomStatus waitingRoomStatus);

    /**
     * Every participant row the user has across the given meetings, newest first. Used to
     * find their most-recent row per meeting (sticky-admit / "Rejoin" CTA) in one query.
     */
    @Query("SELECT mp FROM MeetingParticipant mp WHERE mp.user.email = :email "
            + "AND mp.meeting.id IN :meetingIds ORDER BY mp.joinedAt DESC")
    List<MeetingParticipant> findUserParticipationForMeetings(
            @Param("email") String email, @Param("meetingIds") Collection<Long> meetingIds);

    /** Every distinct user who attended the meeting — recipients for the "summary ready" email. */
    @Query("SELECT DISTINCT mp.user FROM MeetingParticipant mp WHERE mp.meeting = :meeting")
    List<User> findDistinctUsersByMeeting(@Param("meeting") Meeting meeting);
}
