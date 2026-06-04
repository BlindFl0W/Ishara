package com.ss.isharaback.service;

import io.livekit.server.AccessToken;
import io.livekit.server.CanUpdateOwnMetadata;
import io.livekit.server.RoomJoin;
import io.livekit.server.RoomName;
import io.livekit.server.RoomServiceClient;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.Duration;

/**
 * Service layer for LiveKit SFU integration.
 * <p>
 * Responsibilities:
 * <ul>
 *   <li>Generate signed JWT access tokens for participants to connect to LiveKit rooms</li>
 *   <li>Manage room lifecycle (e.g., force-close a room when a meeting ends)</li>
 * </ul>
 * <p>
 * The room name in LiveKit maps 1:1 to the meeting code in our database.
 */
@Service
@Slf4j
@RequiredArgsConstructor
public class LiveKitService {

    private final RoomServiceClient roomServiceClient;

    @Value("${livekit.api-key}")
    private String apiKey;

    @Value("${livekit.api-secret}")
    private String apiSecret;

    @Value("${livekit.host}")
    private String livekitHost;

    /**
     * Generate a LiveKit JWT access token for a participant.
     * <p>
     * The token encodes:
     * - Which room the participant can join (room name = meeting code)
     * - The participant's identity (user ID as string, unique per room)
     * - The participant's display name
     * - Permissions: join room, publish audio/video, subscribe to others
     *
     * @param roomName            the LiveKit room name (= meeting code, e.g. "ABC-DEF-GHI")
     * @param participantIdentity unique identity within the room (= user ID as string)
     * @param participantName     display name shown to other participants
     * @return signed JWT string that the frontend uses to connect to LiveKit
     */
    public String generateToken(String roomName, String participantIdentity, String participantName) {
        AccessToken token = new AccessToken(apiKey, apiSecret);
        token.setName(participantName);
        token.setIdentity(participantIdentity);
        token.addGrants(
                new RoomJoin(true),
                new RoomName(roomName),
                new CanUpdateOwnMetadata(true)
        );

        // Token valid for 6 hours — covers long meetings; LiveKit will
        // auto-refresh the connection before the token expires.
        token.setTtl(Duration.ofHours(6).toMillis());

        String jwt = token.toJwt();
        log.debug("Generated LiveKit token for participant '{}' in room '{}'",
                participantIdentity, roomName);
        return jwt;
    }

    /**
     * Returns the LiveKit server URL that frontend clients connect to.
     * In Docker, the backend sees "http://livekit:7880" but browsers
     * connect directly to "ws://localhost:7880".
     *
     * @return the WebSocket URL for the frontend to connect to LiveKit
     */
    public String getClientUrl() {
        // In Docker, the backend resolves "http://livekit:7880" but the browser
        // must connect directly. For local dev, this is ws://localhost:7880.
        // In production, this should be overridden via env vars to the public URL.
        return livekitHost.replace("http://livekit:", "ws://localhost:");
    }

    /**
     * Force-close a LiveKit room. Called when the host ends a meeting.
     * All connected participants will be disconnected immediately.
     *
     * @param roomName the LiveKit room name (= meeting code)
     */
    public void endRoom(String roomName) {
        try {
            roomServiceClient.deleteRoom(roomName).execute();
            log.info("LiveKit room '{}' deleted successfully", roomName);
        } catch (Exception e) {
            // Room may not exist if nobody connected yet — that's fine
            log.warn("Failed to delete LiveKit room '{}': {}", roomName, e.getMessage());
        }
    }
}
