package com.ss.isharaback.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serial;
import java.io.Serializable;
import java.time.OffsetDateTime;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class ChatMessage implements Serializable {
    @Serial
    private static final long serialVersionUID = 1L;

    @JsonProperty("timestamp")
    private OffsetDateTime timestamp;

    @JsonProperty("user_id")
    private Long userId;

    @JsonProperty("message")
    private String message;
}
