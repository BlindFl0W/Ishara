package com.ss.isharaback.repository;

import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.Summary;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface SummaryRepository extends JpaRepository<Summary, Long> {

    /** The most recent summary for a meeting (there is normally exactly one). */
    Optional<Summary> findFirstByMeetingOrderByGeneratedAtDesc(Meeting meeting);
}
