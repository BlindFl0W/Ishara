package com.ss.isharaback.dto.meeting.signal;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * ICE server configuration served to clients by /api/meetings/ice-servers.
 * Clients use this to configure their RTCPeerConnection, allowing TURN
 * credentials to be rotated server-side without frontend redeployment.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class IceServerConfig {

    /**
     * STUN/TURN server URL, e.g. "stun:stun.l.google.com:19302"
     * or "turn:myserver.com:3478".
     */
    private String urls;

    /**
     * TURN username — null for STUN-only servers.
     */
    private String username;

    /**
     * TURN credential — null for STUN-only servers.
     */
    private String credential;
}
