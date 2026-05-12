package com.ss.isharaback.dto.meeting.signal;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Sent to /app/meeting/{code}/media-state when a participant toggles
 * their microphone, camera, or screen share.
 * Null fields mean "no change" — only non-null values are applied.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class MediaStateMessage {

    /**
     * true = mic on, false = mic off, null = unchanged.
     */
    private Boolean audioEnabled;

    /**
     * true = camera on, false = camera off, null = unchanged.
     * Sign-language users should be prompted when setting to false.
     */
    private Boolean videoEnabled;

    /**
     * true = screen share active, false = screen share stopped, null = unchanged.
     */
    private Boolean screenSharing;
}
