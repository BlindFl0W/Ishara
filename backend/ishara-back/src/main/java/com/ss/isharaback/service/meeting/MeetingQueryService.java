package com.ss.isharaback.service.meeting;

import com.ss.isharaback.dto.meeting.MeetingDetailResponse;
import com.ss.isharaback.dto.meeting.MeetingResponse;
import com.ss.isharaback.dto.meeting.signal.ChatMessageResponse;
import com.ss.isharaback.dto.participant.MeetingParticipantResponse;
import com.ss.isharaback.mapper.MeetingMapper;
import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.MeetingParticipant;
import com.ss.isharaback.model.User;
import com.ss.isharaback.model.enums.DisconnectReason;
import com.ss.isharaback.model.enums.MeetingStatus;
import com.ss.isharaback.model.enums.WaitingRoomStatus;
import com.ss.isharaback.repository.MeetingChatRepository;
import com.ss.isharaback.repository.MeetingParticipantRepository;
import com.ss.isharaback.repository.MeetingRepository;
import com.ss.isharaback.util.SecurityUtils;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Read-only meeting queries: full detail, active participants, and the current user's
 * meeting list. Split out of the former {@code MeetingService} god class.
 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class MeetingQueryService {

    private final MeetingRepository meetingRepository;
    private final MeetingParticipantRepository participantRepository;
    private final MeetingChatRepository chatRepository;
    private final MeetingMapper meetingMapper;
    private final MeetingAccess access;

    /** Full meeting detail — participants and recent chat. */
    public MeetingDetailResponse getMeetingDetail(String meetingCode) {
        Meeting meeting = access.getMeetingByCode(meetingCode);
        List<MeetingParticipant> active = participantRepository.findActiveParticipantsByMeeting(meeting);
        List<MeetingParticipantResponse> participantResponses = meetingMapper.toParticipantResponseList(active);
        List<ChatMessageResponse> chatMessages = meetingMapper.toChatMessageResponseList(
                chatRepository.findByMeetingOrderBySentAtAsc(meeting));
        MeetingDetailResponse response =
                meetingMapper.toMeetingDetailResponse(meeting, participantResponses, chatMessages);
        response.setCurrentUserAdmitted(isCurrentUserAdmitted(meeting));
        return response;
    }

    /**
     * Whether the current user can re-enter without knocking: their most recent participant
     * row is ADMITTED and they were not kicked. Mirrors the sticky-admit rule in
     * {@code MeetingParticipantService.wasPreviouslyAdmitted} and drives the "Rejoin" CTA.
     */
    private boolean isCurrentUserAdmitted(Meeting meeting) {
        User user;
        try {
            user = access.getCurrentUser();
        } catch (Exception e) {
            return false;
        }
        return participantRepository.findFirstByMeetingAndUserOrderByJoinedAtDesc(meeting, user)
                .map(row -> row.getWaitingRoomStatus() == WaitingRoomStatus.ADMITTED
                        && !DisconnectReason.HOST_KICKED.name().equals(row.getDisconnectReason()))
                .orElse(false);
    }

    /** Active participants in a meeting. */
    public List<MeetingParticipantResponse> getActiveParticipants(String meetingCode) {
        Meeting meeting = access.getMeetingByCode(meetingCode);
        return meetingMapper.toParticipantResponseList(
                participantRepository.findActiveParticipantsByMeeting(meeting));
    }

    /** All meetings the current user hosted or participated in. */
    public List<MeetingResponse> getUserMeetings() {
        String email = SecurityUtils.getCurrentUsername();
        List<Meeting> userMeetings = meetingRepository.findUserMeetingsByEmail(email);

        if (userMeetings.isEmpty()) {
            return List.of();
        }

        // Head-count per meeting in two grouped queries instead of one-per-row (no N+1).
        // ENDED meetings count distinct attendees over the whole session; live meetings
        // count currently active participants.
        List<Long> endedIds = userMeetings.stream()
                .filter(m -> m.getStatus() == MeetingStatus.ENDED)
                .map(Meeting::getId)
                .collect(Collectors.toList());
        List<Long> liveIds = userMeetings.stream()
                .filter(m -> m.getStatus() != MeetingStatus.ENDED)
                .map(Meeting::getId)
                .collect(Collectors.toList());

        Map<Long, Long> countByMeetingId = new HashMap<>();
        if (!liveIds.isEmpty()) {
            participantRepository.countActiveParticipantsGrouped(liveIds)
                    .forEach(row -> countByMeetingId.put((Long) row[0], (Long) row[1]));
        }
        if (!endedIds.isEmpty()) {
            participantRepository.countDistinctUsersGrouped(endedIds)
                    .forEach(row -> countByMeetingId.put((Long) row[0], (Long) row[1]));
        }

        // Most-recent participant row per meeting (one query) → "Rejoin" CTA. A user who was
        // admitted can re-enter without knocking even after they leave, so this is keyed on
        // the sticky-admit rule, not on a still-open session.
        List<Long> allMeetingIds = userMeetings.stream().map(Meeting::getId).collect(Collectors.toList());
        Map<Long, MeetingParticipant> latestRowByMeeting = new HashMap<>();
        participantRepository.findUserParticipationForMeetings(email, allMeetingIds)
                .forEach(row -> latestRowByMeeting.putIfAbsent(row.getMeeting().getId(), row));

        return userMeetings.stream()
                .map(m -> {
                    MeetingResponse response = meetingMapper.toMeetingResponse(
                            m, countByMeetingId.getOrDefault(m.getId(), 0L).intValue());
                    response.setJoined(isRejoinable(m, latestRowByMeeting.get(m.getId())));
                    return response;
                })
                .collect(Collectors.toList());
    }

    /**
     * Whether the user can re-enter a meeting without knocking: it is still joinable and
     * their most-recent row is ADMITTED and not kicked. Mirrors {@link #isCurrentUserAdmitted}.
     */
    private boolean isRejoinable(Meeting meeting, MeetingParticipant latestRow) {
        if (meeting.getStatus() == MeetingStatus.ENDED || meeting.getStatus() == MeetingStatus.CANCELED) {
            return false;
        }
        return latestRow != null
                && latestRow.getWaitingRoomStatus() == WaitingRoomStatus.ADMITTED
                && !DisconnectReason.HOST_KICKED.name().equals(latestRow.getDisconnectReason());
    }
}
