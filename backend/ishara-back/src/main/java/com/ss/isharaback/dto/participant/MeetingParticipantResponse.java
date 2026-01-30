package com.ss.isharaback.dto.participant;

import com.ss.isharaback.dto.user.UserSummaryResponse;
import com.ss.isharaback.model.enums.ParticipantRole;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.OffsetDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class MeetingParticipantResponse {
    private UserSummaryResponse user;
    private ParticipantRole role;
    private OffsetDateTime joinedAt;
    private OffsetDateTime leftAt;
}
