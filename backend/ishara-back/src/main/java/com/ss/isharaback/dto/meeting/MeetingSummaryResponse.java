package com.ss.isharaback.dto.meeting;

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
public class MeetingSummaryResponse {
    private Long id;
    private String title;
    private OffsetDateTime startTime;
    private MeetingStatus status;
    private String hostName;
}