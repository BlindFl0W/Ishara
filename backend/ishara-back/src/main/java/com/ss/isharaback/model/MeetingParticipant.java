package com.ss.isharaback.model;

import com.ss.isharaback.model.enums.ParticipantRole;
import jakarta.persistence.*;
import lombok.*;

import java.time.OffsetDateTime;

@Entity
@Table(name = "meeting_participants", indexes = {
        @Index(name = "idx_participants_meeting_id", columnList = "meeting_id"),
        @Index(name = "idx_participants_user_id", columnList = "user_id")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class MeetingParticipant {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "meeting_id", nullable = false)
    private Meeting meeting;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "user_id", nullable = false)
    private User user;

    @Column(name = "participant_name", length = 100)
    private String participantName;

    @Enumerated(EnumType.STRING)
    @Column(name = "role", length = 20)
    @Builder.Default
    private ParticipantRole role = ParticipantRole.PARTICIPANT;

    @Column(name = "joined_at")
    private OffsetDateTime joinedAt;

    @Column(name = "left_at")
    private OffsetDateTime leftAt;

    // ── Real-time media state ──────────────────────────────────────────────────

    /**
     * Whether the participant's microphone is currently on.
     * Respects meeting-level muteOnJoin setting at join time.
     */
    @Column(name = "audio_enabled")
    @Builder.Default
    private boolean audioEnabled = true;

    /**
     * Whether the participant's camera is currently on.
     * Critical for sign-language users — other participants need to know who is
     * signing.
     */
    @Column(name = "video_enabled")
    @Builder.Default
    private boolean videoEnabled = true;

    /**
     * Whether the participant is currently sharing their screen.
     */
    @Column(name = "screen_sharing")
    @Builder.Default
    private boolean screenSharing = false;

    /**
     * Whether the participant has raised their hand (visual accessibility cue).
     */
    @Column(name = "hand_raised")
    @Builder.Default
    private boolean handRaised = false;

    /**
     * The STOMP WebSocket session ID. Used to map disconnect events back to
     * this participant and cleanly trigger a leave operation.
     */
    @Column(name = "session_id", length = 100)
    private String sessionId;

    @Override
    public boolean equals(Object o) {
        if (this == o)
            return true;
        if (!(o instanceof MeetingParticipant that))
            return false;
        return meeting != null && meeting.equals(that.meeting) &&
                user != null && user.equals(that.user);
    }

    @Override
    public int hashCode() {
        return getClass().hashCode();
    }
}