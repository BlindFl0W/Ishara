package com.ss.isharaback.dto.meeting.signal;

import com.ss.isharaback.model.enums.MeetingEventType;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.OffsetDateTime;

/**
 * Broadcast meeting event message sent to /topic/meeting/{code}/events.
 * After the LiveKit migration, primarily used for the MEETING_ENDED broadcast.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class MeetingEventMessage {

    private MeetingEventType type;

    private Long userId;

    private String username;

    /**
     * Event-specific payload (can be null for events like MEETING_ENDED).
     */
    private Object data;

    @Builder.Default
    private OffsetDateTime timestamp = OffsetDateTime.now();
}
