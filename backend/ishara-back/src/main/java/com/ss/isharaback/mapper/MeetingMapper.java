package com.ss.isharaback.mapper;

import com.ss.isharaback.dto.meeting.MeetingDetailResponse;
import com.ss.isharaback.dto.meeting.MeetingResponse;
import com.ss.isharaback.dto.meeting.signal.ChatMessageResponse;
import com.ss.isharaback.dto.participant.MeetingParticipantResponse;
import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.MeetingChat;
import com.ss.isharaback.model.MeetingParticipant;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.stream.Collectors;

/**
 * Manual mapper for Meeting and related entities.
 * Follows the same pattern as {@link UserMapper} — explicit, no reflection magic.
 */
@Component
@RequiredArgsConstructor
public class MeetingMapper {

    private final UserMapper userMapper;

    // ── Meeting ───────────────────────────────────────────────────────────────

    /**
     * Lightweight summary used in list views (My Meetings, dashboard).
     * Does NOT fetch collections — caller provides participant count separately.
     */
    public MeetingResponse toMeetingResponse(Meeting meeting, int participantCount) {
        if (meeting == null) return null;

        return MeetingResponse.builder()
                .id(meeting.getId())
                .meetingCode(meeting.getMeetingCode())
                .host(userMapper.toSummaryResponse(meeting.getHost()))
                .title(meeting.getTitle())
                .description(meeting.getDescription())
                .type(meeting.getType())
                .startTime(meeting.getStartTime())
                .endTime(meeting.getEndTime())
                .actualStartTime(meeting.getActualStartTime())
                .status(meeting.getStatus())
                .createdAt(meeting.getCreatedAt())
                .participantCount(participantCount)
                .build();
    }

    /**
     * Full detail response including participants, recordings, summaries, and
     * recent chat. Used by the GET /api/meetings/{code} endpoint and on joining
     * to hydrate the client with current meeting state.
     */
    public MeetingDetailResponse toMeetingDetailResponse(
            Meeting meeting,
            List<MeetingParticipantResponse> participants,
            List<ChatMessageResponse> chatMessages
    ) {
        if (meeting == null) return null;

        return MeetingDetailResponse.builder()
                .id(meeting.getId())
                .meetingCode(meeting.getMeetingCode())
                .host(userMapper.toSummaryResponse(meeting.getHost()))
                .title(meeting.getTitle())
                .description(meeting.getDescription())
                .type(meeting.getType())
                .startTime(meeting.getStartTime())
                .endTime(meeting.getEndTime())
                .actualStartTime(meeting.getActualStartTime())
                .actualEndTime(meeting.getActualEndTime())
                .status(meeting.getStatus())
                .createdAt(meeting.getCreatedAt())
                .settings(meeting.getSettings())
                .participants(participants)
                .chatMessages(chatMessages)
                .build();
    }

    // ── MeetingParticipant ────────────────────────────────────────────────────

    /**
     * Maps a participant entity to its response DTO.
     * Real-time media state (mic/cam/screen/hand) is intentionally omitted —
     * it is managed by LiveKit client SDK (useParticipants hook) on the frontend.
     */
    public MeetingParticipantResponse toParticipantResponse(MeetingParticipant participant) {
        if (participant == null) return null;

        return MeetingParticipantResponse.builder()
                .participantId(participant.getId())
                .participantName(participant.getParticipantName())
                .user(userMapper.toSummaryResponse(participant.getUser()))
                .role(participant.getRole())
                .joinedAt(participant.getJoinedAt())
                .leftAt(participant.getLeftAt())
                .livekitIdentity(participant.getLivekitIdentity())
                .livekitParticipantSid(participant.getLivekitParticipantSid())
                .disconnectReason(participant.getDisconnectReason())
                .waitingRoomStatus(participant.getWaitingRoomStatus())
                .build();
    }

    public List<MeetingParticipantResponse> toParticipantResponseList(List<MeetingParticipant> participants) {
        if (participants == null) return List.of();
        return participants.stream()
                .map(this::toParticipantResponse)
                .collect(Collectors.toList());
    }

    // ── MeetingChat ───────────────────────────────────────────────────────────

    public ChatMessageResponse toChatMessageResponse(MeetingChat chat) {
        if (chat == null) return null;

        return ChatMessageResponse.builder()
                .id(chat.getId())
                .senderId(chat.getSender().getId())
                .senderName(chat.getSenderName())
                .message(chat.getMessage())
                .sentAt(chat.getSentAt())
                .build();
    }

    public List<ChatMessageResponse> toChatMessageResponseList(List<MeetingChat> chats) {
        if (chats == null) return List.of();
        return chats.stream()
                .map(this::toChatMessageResponse)
                .collect(Collectors.toList());
    }
}
