package com.ss.isharaback.dto.webrtc;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class LeaveMeetingMessage {
    private String meetingCode;
    private String participantId;     // WebRTC session ID
    private Long userId;              // Database user ID
}