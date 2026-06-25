package com.ss.isharaback.repository;

import com.ss.isharaback.model.Meeting;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface MeetingRepository extends JpaRepository<Meeting, Long> {

    Optional<Meeting> findByMeetingCode(String meetingCode);

    boolean existsByMeetingCode(String meetingCode);

    /**
     * Meetings where the given user is a host or participant.
     */
    @Query("""
            SELECT m FROM Meeting m
            WHERE m.host.email = :email OR EXISTS (SELECT 1 FROM m.participants p WHERE p.user.email = :email)
            ORDER BY m.createdAt DESC
            """)
    List<Meeting> findUserMeetingsByEmail(@Param("email") String email);
}
