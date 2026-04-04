package com.ss.isharaback.dto.webrtc;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ParticipantInfo {
    private String participantId;
    private Long userId;
    private String participantName;
    private boolean isHost;
    private boolean audioMuted;
    private boolean videoMuted;
    private Long joinedAt;
}
