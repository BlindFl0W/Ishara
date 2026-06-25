package com.ss.isharaback.dto.meeting;

import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Request DTO for creating a meeting "for later" — saved immediately but not started.
 * The meeting gets status READY and type LATER.
 * The host can start it from the dashboard at any time via POST /meetings/{code}/start.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CreateLaterMeetingRequest {

    @Size(max = 255, message = "Title must not exceed 255 characters")
    private String title;

    @Size(max = 2000, message = "Description must not exceed 2000 characters")
    private String description;
}
