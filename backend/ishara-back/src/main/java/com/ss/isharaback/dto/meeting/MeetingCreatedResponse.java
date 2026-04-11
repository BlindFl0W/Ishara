package com.ss.isharaback.dto.meeting;

import com.ss.isharaback.model.MeetingSettings;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.OffsetDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class MeetingCreatedResponse {
    private Long meetingId;
    private String meetingCode;
    private String title;
    private String hostName;
    private String type;
    private OffsetDateTime scheduledStartTime;
    /** Shareable link for inviting others to the meeting. */
    private String joinUrl;
    private MeetingSettings settings;
}