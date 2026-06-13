package com.ss.isharaback.service;

import io.livekit.server.AccessToken;
import io.livekit.server.CanPublishSources;
import io.livekit.server.CanUpdateOwnMetadata;
import io.livekit.server.RoomAdmin;
import io.livekit.server.RoomJoin;
import io.livekit.server.RoomName;
import io.livekit.server.RoomServiceClient;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.List;

/**
 * Service layer for LiveKit SFU integration.
 * <p>
 * Responsibilities:
 * <ul>
 *   <li>Generate signed JWT access tokens with role-based permissions</li>
 *   <li>Manage room lifecycle (force-close a room when a meeting ends)</li>
 *   <li>Host management: mute participants, remove participants, set spotlight</li>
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

    // ── Token Generation ──────────────────────────────────────────────────────

    /**
     * Generate a LiveKit JWT access token with role-appropriate permissions.
     * <p>
     * <b>Host grants:</b> {@code RoomAdmin=true} — allows muting other participants,
     * removing participants, and updating room metadata (spotlight).<br>
     * <b>Participant grants:</b> standard publish/subscribe only.
     *
     * @param roomName    the LiveKit room name (= meeting code)
     * @param identity    unique identity within the room (= user ID as string)
     * @param displayName display name shown to other participants
     * @param isHost      true to include RoomAdmin privileges
     * @return signed JWT string the frontend uses to connect to LiveKit
     */
    public String generateToken(
            String roomName,
            String identity,
            String displayName,
            String metadata,
            boolean isHost,
            boolean screenShareEnabled) {
        AccessToken token = new AccessToken(apiKey, apiSecret);
        token.setName(displayName);
        token.setIdentity(identity);
        token.setMetadata(metadata);

        List<String> publishSources = screenShareEnabled
                ? List.of("microphone", "camera", "screen_share", "screen_share_audio")
                : List.of("microphone", "camera");

        if (isHost) {
            token.addGrants(
                    new RoomJoin(true),
                    new RoomName(roomName),
                    new RoomAdmin(true),
                    new CanUpdateOwnMetadata(true),
                    new CanPublishSources(publishSources)
            );
            log.debug("Generated HOST token for '{}' in room '{}'", identity, roomName);
        } else {
            token.addGrants(
                    new RoomJoin(true),
                    new RoomName(roomName),
                    new CanUpdateOwnMetadata(true),
                    new CanPublishSources(publishSources)
            );
            log.debug("Generated PARTICIPANT token for '{}' in room '{}'", identity, roomName);
        }

        // 6-hour TTL — LiveKit auto-refreshes the connection before expiry
        token.setTtl(Duration.ofHours(6).toMillis());
        return token.toJwt();
    }

    // ── Room Lifecycle ────────────────────────────────────────────────────────

    /**
     * Returns the LiveKit WebSocket URL for the frontend to connect to.
     * In Docker, the backend resolves "http://livekit:7880" but browsers
     * connect directly. In production, override via env vars.
     */
    public String getClientUrl() {
        return livekitHost.replace("http://livekit:", "ws://localhost:");
    }

    /**
     * Force-close a LiveKit room. Called when the host ends a meeting.
     * All connected participants will be disconnected immediately.
     */
    public void endRoom(String roomName) {
        try {
            roomServiceClient.deleteRoom(roomName).execute();
            log.info("LiveKit room '{}' deleted successfully", roomName);
        } catch (Exception e) {
            log.warn("Failed to delete LiveKit room '{}': {}", roomName, e.getMessage());
        }
    }

    // ── Host Management ───────────────────────────────────────────────────────

    /**
     * Server-side mute or unmute a participant's track.
     * The host calls this; the participant's client receives a forced mute event.
     *
     * @param roomName  the LiveKit room name (= meeting code)
     * @param identity  the target participant's identity (= user ID as string)
     * @param trackSid  the SID of the specific track to mute (audio or video)
     * @param muted     true to mute, false to unmute
     */
    public void muteParticipant(String roomName, String identity, String trackSid, boolean muted) {
        try {
            roomServiceClient.mutePublishedTrack(roomName, identity, trackSid, muted).execute();
            log.info("LiveKit: {} track {} for participant '{}' in room '{}'",
                    muted ? "Muted" : "Unmuted", trackSid, identity, roomName);
        } catch (Exception e) {
            log.error("Failed to mute participant '{}' in room '{}': {}", identity, roomName, e.getMessage());
            throw new RuntimeException("Failed to mute participant", e);
        }
    }

    /**
     * Forcibly remove (kick) a participant from a LiveKit room.
     * The participant_left webhook will fire with reason SERVER_KICKED.
     *
     * @param roomName the LiveKit room name (= meeting code)
     * @param identity the target participant's identity (= user ID as string)
     */
    public void removeParticipant(String roomName, String identity) {
        try {
            roomServiceClient.removeParticipant(roomName, identity).execute();
            log.info("LiveKit: Removed participant '{}' from room '{}'", identity, roomName);
        } catch (Exception e) {
            log.error("Failed to remove participant '{}' from room '{}': {}", identity, roomName, e.getMessage());
            throw new RuntimeException("Failed to remove participant", e);
        }
    }

    /**
     * Update the LiveKit room metadata. Used to broadcast spotlight state to all clients.
     * <p>
     * Frontend clients subscribe to {@code RoomEvent.RoomMetadataChanged} and parse
     * the metadata JSON to determine which participant is spotlighted.
     *
     * @param roomName the LiveKit room name (= meeting code)
     * @param metadata JSON string, e.g. {@code {"spotlight":"123"}} or {@code {}} to clear
     */
    public void updateRoomMetadata(String roomName, String metadata) {
        try {
            roomServiceClient.updateRoomMetadata(roomName, metadata).execute();
            log.info("LiveKit: Updated room metadata for '{}': {}", roomName, metadata);
        } catch (Exception e) {
            log.error("Failed to update room metadata for '{}': {}", roomName, e.getMessage());
            throw new RuntimeException("Failed to update room metadata", e);
        }
    }

    /**
     * Read the current LiveKit room metadata JSON for a room.
     * <p>
     * Used server-side to consult host-controlled settings (e.g. the
     * {@code accessType} that drives the waiting-room gate) at join time.
     *
     * @param roomName the LiveKit room name (= meeting code)
     * @return the room's metadata JSON string, or {@code null} if the room does
     *         not exist yet or the lookup fails
     */
    public String getRoomMetadata(String roomName) {
        try {
            var response = roomServiceClient.listRooms(List.of(roomName)).execute();
            var rooms = response.body();
            if (rooms == null || rooms.isEmpty()) {
                return null;
            }
            return rooms.get(0).getMetadata();
        } catch (Exception e) {
            log.warn("Failed to read room metadata for '{}': {}", roomName, e.getMessage());
            return null;
        }
    }
}
