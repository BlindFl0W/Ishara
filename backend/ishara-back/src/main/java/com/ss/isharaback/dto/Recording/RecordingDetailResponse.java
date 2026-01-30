package com.ss.isharaback.dto.Recording;

import com.ss.isharaback.dto.ChatMessage;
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
public class RecordingDetailResponse {
    private Long id;
    private Long meetingId;
    private String videoPath;
    private List<ChatMessage> chatLog;
    private OffsetDateTime recordedAt;
}
