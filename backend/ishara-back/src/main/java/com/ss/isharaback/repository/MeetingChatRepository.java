package com.ss.isharaback.repository;

import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.MeetingChat;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.time.OffsetDateTime;
import java.util.List;

@Repository
public interface MeetingChatRepository extends JpaRepository<MeetingChat, Long> {

    /**
     * Full chat history for a meeting, chronologically ordered.
     * Used for REST history endpoint and archiving to Recording on meeting end.
     */
    List<MeetingChat> findByMeetingOrderBySentAtAsc(Meeting meeting);

    /**
     * Messages after a given timestamp — used for "catch-up" on reconnect.
     */
    List<MeetingChat> findByMeetingAndSentAtAfterOrderBySentAtAsc(Meeting meeting, OffsetDateTime after);

    /** Count messages in a meeting (for analytics). */
    long countByMeeting(Meeting meeting);
}
