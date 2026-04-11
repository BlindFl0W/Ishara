package com.ss.isharaback.dto.meeting.signal;

import com.ss.isharaback.model.enums.MeetingEventType;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.OffsetDateTime;

/**
 * Broadcast meeting event message sent to /topic/meeting/{code}/events.
 * Used for participant join/leave, media state changes, hand raise, etc.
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
     * Event-specific payload. For MEDIA_STATE_CHANGED this is a MediaStateMessage;
     * for PARTICIPANT_JOINED it is a MeetingParticipantResponse; etc.
     */
    private Object data;

    @Builder.Default
    private OffsetDateTime timestamp = OffsetDateTime.now();
}
