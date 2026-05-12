package com.ss.isharaback.dto.meeting;

import com.ss.isharaback.model.MeetingSettings;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.OffsetDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CreateScheduledMeetingRequest {

    @NotBlank(message = "Title is required")
    @Size(max = 255, message = "Title must not exceed 255 characters")
    private String title;

    @Size(max = 2000, message = "Description must not exceed 2000 characters")
    private String description;

    private OffsetDateTime scheduledStartTime;
    private OffsetDateTime scheduledEndTime;

    /** Optional — defaults applied server-side if null. */
    private MeetingSettings settings;
}
