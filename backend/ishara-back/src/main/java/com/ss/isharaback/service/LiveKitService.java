package com.ss.isharaback.service;

import io.livekit.server.AccessToken;
import io.livekit.server.AgentDispatchServiceClient;
import io.livekit.server.CanPublishSources;
import io.livekit.server.CanUpdateOwnMetadata;
import io.livekit.server.RoomAdmin;
import io.livekit.server.RoomJoin;
import io.livekit.server.RoomName;
import io.livekit.server.RoomServiceClient;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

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
    private final AgentDispatchServiceClient agentDispatchServiceClient;
    private final ObjectMapper objectMapper;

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

    /**
     * Build the participant metadata JSON embedded in the LiveKit token.
     * Carries the user's saved sign/caption language preferences so the meeting
     * UI can bootstrap them without a separate lookup.
     */
    public String buildParticipantMetadata(
            String signLanguageCode,
            String captionLanguageCode,
            String spokenLanguageCode) {
        try {
            return objectMapper.writeValueAsString(
                    new ParticipantLanguageMetadata(signLanguageCode, captionLanguageCode, spokenLanguageCode));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Failed to build LiveKit participant metadata", e);
        }
    }

    private record ParticipantLanguageMetadata(
            String signLanguageCode,
            String captionLanguageCode,
            String spokenLanguageCode) {}

    // ── Room Lifecycle ────────────────────────────────────────────────────────

    @Value("${livekit.external-url:}")
    private String livekitExternalUrl;

    /**
     * Returns the LiveKit WebSocket URL for the frontend to connect to.
     * In Docker, the backend resolves "http://livekit:7880" but browsers
     * connect directly. In production, override via env vars.
     */
    public String getClientUrl() {
        if (livekitExternalUrl != null && !livekitExternalUrl.isEmpty()) {
            return livekitExternalUrl;
        }
        return livekitHost.replace("http://livekit:", "ws://localhost:");
    }

    /**
     * Dispatch both AI agents into a newly started room.
     * <p>
     * Named agents do not auto-join rooms — they must be explicitly dispatched. Called
     * from the {@code room_started} webhook so both agents arrive as the first real
     * participant enters. Best-effort: a failure here is logged but not re-thrown
     * (LiveKit may retry room_started, or the agents can be dispatched manually).
     *
     * @param roomName the LiveKit room name (= meeting code)
     */
    public void dispatchAgentsToRoom(String roomName) {
        for (String agentName : List.of("caption-agent", "sign-agent")) {
            try {
                agentDispatchServiceClient.createDispatch(roomName, agentName, null, null).execute();
                log.info("LiveKit: dispatched {} to room '{}'", agentName, roomName);
            } catch (Exception e) {
                log.warn("LiveKit: failed to dispatch {} to room '{}': {}", agentName, roomName, e.getMessage());
            }
        }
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
     * Flip the room-level {@code captionsActive} flag the caption agent reads to decide
     * whether to run ASR. Unlike {@link #updateRoomMetadata}, this is a read-merge-write so
     * it preserves host-owned metadata (spotlight, forced mutes, toggles) instead of clobbering
     * it — the demand gate and the host controls write the same metadata blob from different
     * places. Best-effort: if the room does not exist yet (no participants), this is a no-op.
     *
     * @param roomName the LiveKit room name (= meeting code)
     * @param active   true to enable captioning, false to clear the flag
     */
    public void setRoomCaptionsActive(String roomName, boolean active) {
        try {
            Map<String, Object> metadata = readRoomMetadata(roomName);
            if (active) {
                metadata.put("captionsActive", true);
            } else {
                metadata.remove("captionsActive");
            }
            roomServiceClient.updateRoomMetadata(roomName, objectMapper.writeValueAsString(metadata)).execute();
            log.info("LiveKit: captionsActive={} for room '{}'", active, roomName);
        } catch (Exception e) {
            log.warn("Failed to set captionsActive={} for room '{}': {}", active, roomName, e.getMessage());
        }
    }

    /**
     * Flip the room-level {@code summaryActive} flag that every client reads to show the
     * "capturing for summary" indicator. Read-merge-write so it preserves host-owned metadata,
     * mirroring {@link #setRoomCaptionsActive}. Best-effort: a no-op if the room is gone.
     *
     * @param roomName the LiveKit room name (= meeting code)
     * @param active   true while summarization is enabled, false to clear the flag
     */
    public void setRoomSummaryActive(String roomName, boolean active) {
        try {
            Map<String, Object> metadata = readRoomMetadata(roomName);
            if (active) {
                metadata.put("summaryActive", true);
            } else {
                metadata.remove("summaryActive");
            }
            roomServiceClient.updateRoomMetadata(roomName, objectMapper.writeValueAsString(metadata)).execute();
            log.info("LiveKit: summaryActive={} for room '{}'", active, roomName);
        } catch (Exception e) {
            log.warn("Failed to set summaryActive={} for room '{}': {}", active, roomName, e.getMessage());
        }
    }

    /** Read and parse the current room metadata JSON, or an empty map if absent/unparseable. */
    private Map<String, Object> readRoomMetadata(String roomName) {
        try {
            var rooms = roomServiceClient.listRooms(List.of(roomName)).execute().body();
            if (rooms != null && !rooms.isEmpty()) {
                String existing = rooms.getFirst().getMetadata();
                if (!existing.isBlank()) {
                    return objectMapper.readValue(existing, new TypeReference<LinkedHashMap<String, Object>>() {});
                }
            }
        } catch (Exception e) {
            log.warn("Failed to read room metadata for '{}': {}", roomName, e.getMessage());
        }
        return new LinkedHashMap<>();
    }
}
