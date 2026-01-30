package com.ss.isharaback.dto.meeting;

import com.ss.isharaback.dto.user.UserSummaryResponse;
import com.ss.isharaback.model.enums.MeetingStatus;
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
    private UserSummaryResponse host;
    private String title;
    private String description;
    private OffsetDateTime startTime;
    private OffsetDateTime endTime;
    private MeetingStatus status;
    private OffsetDateTime createdAt;
    private Integer participantCount;
}