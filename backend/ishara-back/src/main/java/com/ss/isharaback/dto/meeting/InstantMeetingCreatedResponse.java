package com.ss.isharaback.dto.meeting;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Response DTO returned exclusively for INSTANT meeting creation.
 * Contains the LiveKit token and URL so the host can connect immediately
 * without passing through the greenroom.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class InstantMeetingCreatedResponse {
    private Long meetingId;
    private String meetingCode;
    private String title;
    private String hostName;
    /** Always "INSTANT". */
    private String type;
    /** Shareable link for inviting others to the meeting. */
    private String joinUrl;
    /** Signed LiveKit JWT for the host to connect directly. */
    private String livekitToken;
    /** LiveKit WebSocket URL. */
    private String livekitUrl;
    /** Host's preferred sign-language code, or null. Mirrors the knock/admit response. */
    private String signLanguageCode;
    /** Host's preferred caption-language code, or null. Mirrors the knock/admit response. */
    private String captionLanguageCode;
}
