package com.ss.isharaback.dto.meeting;

import com.ss.isharaback.dto.Recording.RecordingResponse;
import com.ss.isharaback.dto.meeting.signal.ChatMessageResponse;
import com.ss.isharaback.dto.participant.MeetingParticipantResponse;
import com.ss.isharaback.dto.summary.SummaryResponse;
import com.ss.isharaback.dto.user.UserSummaryResponse;
import com.ss.isharaback.model.enums.MeetingAccessType;
import com.ss.isharaback.model.enums.MeetingStatus;
import com.ss.isharaback.model.enums.MeetingType;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.OffsetDateTime;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class MeetingDetailResponse {
    private Long id;
    private String meetingCode;
    private UserSummaryResponse host;
    private String title;
    private String description;
    private MeetingType type;
    private OffsetDateTime startTime;
    private OffsetDateTime endTime;
    private OffsetDateTime actualStartTime;
    private OffsetDateTime actualEndTime;
    private MeetingStatus status;
    /** Waiting-room access policy — drives the green-room "Join" vs "Ask to join" CTA. */
    private MeetingAccessType accessType;
    private OffsetDateTime createdAt;
    private List<MeetingParticipantResponse> participants;
    private List<RecordingResponse> recordings;
    private List<SummaryResponse> summaries;
    private List<ChatMessageResponse> chatMessages;
    /**
     * True when the current user's most recent participant row is ADMITTED and not kicked,
     * i.e. they can re-enter without knocking — drives the green-room "Rejoin" CTA.
     */
    private boolean currentUserAdmitted;
}