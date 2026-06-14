package com.ss.isharaback.service.meeting;

import com.ss.isharaback.dto.meeting.signal.MeetingEventMessage;
import com.ss.isharaback.mapper.MeetingMapper;
import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.MeetingParticipant;
import com.ss.isharaback.model.User;
import com.ss.isharaback.model.enums.MeetingEventType;
import lombok.RequiredArgsConstructor;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;

import java.time.OffsetDateTime;

/**
 * Owns every STOMP destination and {@link MeetingEventMessage} construction for the
 * meeting domain: the per-meeting events topic and the per-user events queue.
 * Centralizing it here keeps the destination naming and event-building in one place
 * (was duplicated across the former {@code MeetingService}).
 */
@Component
@RequiredArgsConstructor
public class MeetingEventPublisher {

    private final SimpMessagingTemplate messagingTemplate;
    private final MeetingMapper meetingMapper;

    /** Per-user STOMP queue for directed meeting events (admit/deny/ended). */
    private static final String USER_EVENTS_QUEUE = "/queue/meeting-events";

    /** STOMP topic that fans meeting events out to everyone watching a meeting. */
    private static String eventsTopic(String meetingCode) {
        return "/topic/meeting/" + meetingCode + "/events";
    }

    /**
     * Broadcast MEETING_STARTED to the meeting topic so any WAITING_FOR_HOST clients
     * re-knock and join (no polling).
     */
    public void broadcastMeetingStarted(String meetingCode) {
        MeetingEventMessage event = MeetingEventMessage.builder()
                .type(MeetingEventType.MEETING_STARTED)
                .timestamp(OffsetDateTime.now())
                .build();
        messagingTemplate.convertAndSend(eventsTopic(meetingCode), event);
    }

    /**
     * Broadcast KNOCK_CANCELED so the host drops a waiting participant who left.
     */
    public void broadcastKnockCanceled(String meetingCode, User user) {
        MeetingEventMessage event = MeetingEventMessage.builder()
                .type(MeetingEventType.KNOCK_CANCELED)
                .userId(user.getId())
                .username(user.getName())
                .timestamp(OffsetDateTime.now())
                .build();
        messagingTemplate.convertAndSend(eventsTopic(meetingCode), event);
    }

    /**
     * Broadcast a PARTICIPANT_WAITING event to the meeting topic so the host's client
     * shows the participant in the waiting room.
     */
    public void notifyHostOfWaitingParticipant(Meeting meeting, MeetingParticipant participant) {
        MeetingEventMessage event = MeetingEventMessage.builder()
                .type(MeetingEventType.PARTICIPANT_WAITING)
                .userId(participant.getUser().getId())
                .username(participant.getUser().getName())
                .data(meetingMapper.toParticipantResponse(participant))
                .timestamp(OffsetDateTime.now())
                .build();
        messagingTemplate.convertAndSend(eventsTopic(meeting.getMeetingCode()), event);
    }

    public void broadcastToUser(String userEmail, MeetingEventType type, Long userId, String username) {
        broadcastToUser(userEmail, type, userId, username, null);
    }

    public void broadcastToUser(String userEmail, MeetingEventType type, Long userId, String username, Object data) {
        MeetingEventMessage event = MeetingEventMessage.builder()
                .type(type)
                .userId(userId)
                .username(username)
                .data(data)
                .timestamp(OffsetDateTime.now())
                .build();
        messagingTemplate.convertAndSendToUser(userEmail, USER_EVENTS_QUEUE, event);
    }
}
