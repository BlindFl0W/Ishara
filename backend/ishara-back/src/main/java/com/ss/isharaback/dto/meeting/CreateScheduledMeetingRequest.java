package com.ss.isharaback.dto.meeting;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CreateScheduledMeetingRequest {

    @Size(max = 255, message = "Title must not exceed 255 characters")
    private String title;

    @Size(max = 2000, message = "Description must not exceed 2000 characters")
    private String description;

    @NotNull(message = "Scheduled start time is required")
    private OffsetDateTime scheduledStartTime;

    /** Optional — meeting has no fixed end time if not provided. */
    private OffsetDateTime scheduledEndTime;

    /** When true and the host has connected Google Calendar, create a Calendar event. */
    private boolean addToGoogleCalendar;

    /** Attendee emails to invite on the Google Calendar event. */
    @Builder.Default
    private List<@Email(message = "Invalid attendee email") String> attendeeEmails = new ArrayList<>();
}
