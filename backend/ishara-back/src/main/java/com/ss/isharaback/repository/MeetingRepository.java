package com.ss.isharaback.repository;

import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.enums.MeetingStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface MeetingRepository extends JpaRepository<Meeting, Long> {

    List<Meeting> findByHostId(Long hostId);

    Optional<Meeting> findByMeetingCode(String meetingCode);

    boolean existsByMeetingCode(String meetingCode);

    List<Meeting> findByHostEmailOrderByCreatedAtDesc(String email);

    List<Meeting> findByStatusOrderByCreatedAtDesc(MeetingStatus status);

    /**
     * Meetings where the given user is a participant (not necessarily the host).
     */
    @Query("""
            SELECT DISTINCT m FROM Meeting m
            JOIN m.participants p
            WHERE p.user.email = :email
            ORDER BY m.createdAt DESC
            """)
    List<Meeting> findMeetingsParticipatedByEmail(@Param("email") String email);
}
