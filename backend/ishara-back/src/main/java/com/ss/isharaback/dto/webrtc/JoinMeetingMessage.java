package com.ss.isharaback.dto.webrtc;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class JoinMeetingMessage {
    private String meetingCode;
    private String participantId;     // WebRTC session ID (UUID)
    private Long userId;              // Database user ID
    private String participantName;
    private boolean isHost;
}