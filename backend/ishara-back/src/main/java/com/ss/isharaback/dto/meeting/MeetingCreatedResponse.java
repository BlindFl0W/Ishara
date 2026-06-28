package com.ss.isharaback.dto.meeting;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.OffsetDateTime;

/**
 * Response DTO for LATER and SCHEDULED meeting creation.
 * No LiveKit token is included — the meeting is saved but not started.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class MeetingCreatedResponse {
    private Long meetingId;
    private String meetingCode;
    private String title;
    private String hostName;
    /** "LATER" or "SCHEDULED". */
    private String type;
    /** Non-null only for SCHEDULED meetings. */
    private OffsetDateTime scheduledStartTime;
    /** Shareable link for inviting others to the meeting. */
    private String joinUrl;
    /** Google Calendar event id when calendar sync was requested. Null otherwise. */
    private String googleEventId;
}