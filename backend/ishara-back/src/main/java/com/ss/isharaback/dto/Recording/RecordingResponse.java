package com.ss.isharaback.dto.Recording;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.OffsetDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class RecordingResponse {
    private Long id;
    private Long meetingId;
    private String videoPath;
    private OffsetDateTime recordedAt;
    private Integer chatMessageCount;
}
