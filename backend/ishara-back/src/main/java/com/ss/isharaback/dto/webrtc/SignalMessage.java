package com.ss.isharaback.dto.webrtc;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SignalMessage {
    private SignalType type;
    private String meetingCode;
    private String senderId;
    private String receiverId;
    private Object payload;
    private Long timestamp;
}