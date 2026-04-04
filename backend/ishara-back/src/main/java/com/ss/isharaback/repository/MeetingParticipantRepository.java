package com.ss.isharaback.repository;

import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.MeetingParticipant;
import com.ss.isharaback.model.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface MeetingParticipantRepository extends JpaRepository<MeetingParticipant, Long> {
    // Find active participant (hasn't left yet)
    @Query("SELECT mp FROM MeetingParticipant mp WHERE mp.meeting = :meeting AND mp.user = :user AND mp.leftAt IS NULL")
    Optional<MeetingParticipant> findActiveParticipant(@Param("meeting") Meeting meeting, @Param("user") User user);

    // Check if user has active session in meeting
    @Query("SELECT CASE WHEN COUNT(mp) > 0 THEN true ELSE false END FROM MeetingParticipant mp WHERE mp.meeting = :meeting AND mp.user = :user AND mp.leftAt IS NULL")
    boolean hasActiveSession(@Param("meeting") Meeting meeting, @Param("user") User user);

    // Get only active participants in a meeting
    @Query("SELECT mp FROM MeetingParticipant mp WHERE mp.meeting = :meeting AND mp.leftAt IS NULL")
    List<MeetingParticipant> findActiveParticipantsByMeeting(@Param("meeting") Meeting meeting);
}
