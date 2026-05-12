package com.ss.isharaback.model;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import lombok.*;

/**
 * Per-meeting configuration settings embedded directly in the Meeting entity.
 * Controls features like waiting room, chat, and participant limits.
 *
 * <p>Uses boxed types (Boolean/Integer) so Jackson can deserialize partial JSON
 * where the caller only sends the fields they want to override. Null fields
 * are filled with defaults in {@code MeetingService.buildSettings()}.
 */
@Embeddable
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class MeetingSettings {

    /**
     * When enabled, participants wait for host approval before entering.
     */
    @Column(name = "waiting_room_enabled")
    @Builder.Default
    private Boolean waitingRoomEnabled = false;

    /**
     * When enabled, all participants join with microphone muted.
     */
    @Column(name = "mute_on_join")
    @Builder.Default
    private Boolean muteOnJoin = false;

    /**
     * Controls whether in-meeting text chat is allowed.
     */
    @Column(name = "chat_enabled")
    @Builder.Default
    private Boolean chatEnabled = true;

    /**
     * Controls whether participants can share their screen.
     */
    @Column(name = "screen_share_enabled")
    @Builder.Default
    private Boolean screenShareEnabled = true;

    /**
     * Maximum number of concurrent participants (WebRTC mesh works well up to ~10).
     */
    @Column(name = "max_participants")
    @Builder.Default
    private Integer maxParticipants = 10;
}
