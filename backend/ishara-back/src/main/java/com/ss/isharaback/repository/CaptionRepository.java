package com.ss.isharaback.repository;

import com.ss.isharaback.model.Caption;
import com.ss.isharaback.model.Meeting;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface CaptionRepository extends JpaRepository<Caption, Long> {

    /**
     * All captions (speech + sign) for a meeting in chronological order. Fetches speaker and
     * language eagerly so the summary transcript can be assembled outside a lazy session.
     */
    @EntityGraph(attributePaths = {"speaker", "spokenLanguage"})
    List<Caption> findByMeetingOrderBySpokenAtAsc(Meeting meeting);
}
