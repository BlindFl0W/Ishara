package com.ss.isharaback.dto.meeting;

import com.ss.isharaback.dto.user.UserSummaryResponse;
import com.ss.isharaback.model.enums.MeetingStatus;
import com.ss.isharaback.model.enums.MeetingType;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.OffsetDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class MeetingResponse {
    private Long id;
    private String meetingCode;
    private UserSummaryResponse host;
    private String title;
    private String description;
    private MeetingType type;
    private OffsetDateTime startTime;
    private OffsetDateTime endTime;
    private OffsetDateTime actualStartTime;
    private MeetingStatus status;
    private OffsetDateTime createdAt;
    private Integer participantCount;
    /**
     * True when the current user can re-enter without knocking (most-recent row ADMITTED &
     * not kicked, meeting still joinable) — drives the dashboard "Rejoin" CTA, even after they
     * have left.
     */
    private boolean joined;
    /** Google Calendar event id — set when calendar sync was used. Null otherwise. */
    private String googleEventId;
    /** Google Calendar event link — surfaced on the dashboard scheduled card. */
    private String googleEventLink;
}