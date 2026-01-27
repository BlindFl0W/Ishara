package com.ss.isharaback.dto.Recording;

import com.ss.isharaback.dto.ChatMessage;
import jakarta.validation.constraints.NotBlank;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CreateRecordingRequest {

    @NotBlank(message = "Video path is required")
    private String videoPath;

    private List<ChatMessage> chatLog;
}
