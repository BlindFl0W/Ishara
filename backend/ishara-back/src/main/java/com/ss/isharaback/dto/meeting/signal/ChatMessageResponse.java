package com.ss.isharaback.dto.meeting.signal;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.OffsetDateTime;

/**
 * Outbound chat message broadcast to /topic/meeting/{code}/chat and
 * returned from the REST chat history endpoint.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ChatMessageResponse {

    private Long id;

    private Long senderId;

    private String senderName;

    private String message;

    private OffsetDateTime sentAt;
}
