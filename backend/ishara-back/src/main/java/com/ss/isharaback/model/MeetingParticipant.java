package com.ss.isharaback.model;

import com.ss.isharaback.model.enums.ParticipantRole;
import com.ss.isharaback.model.enums.WaitingRoomStatus;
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

    // ── LiveKit session identifiers ────────────────────────────────────────────

    /**
     * The LiveKit Participant SID assigned by the SFU for this session.
     * Used to match LiveKit webhook events (participant_left) back to this record.
     * Previously called "sessionId".
     */
    @Column(name = "livekit_participant_sid", length = 100)
    private String livekitParticipantSid;

    /**
     * The LiveKit participant identity string (= userId as String).
     * Stored explicitly so we can look up participants by identity in webhook handlers
     * and host management APIs without relying on the numeric userId format.
     */
    @Column(name = "livekit_identity", length = 100)
    private String livekitIdentity;

    /**
     * Why the participant disconnected from the LiveKit room.
     * Populated by the participant_left webhook event.
     * Example values: CLIENT_INITIATED, NETWORK_LOST, SERVER_KICKED, ROOM_ENDED.
     */
    @Column(name = "disconnect_reason", length = 50)
    private String disconnectReason;

    // ── Waiting room ───────────────────────────────────────────────────────────

    /**
     * Admission status for the waiting room feature.
     * When waitingRoomEnabled = false on the meeting, this defaults to ADMITTED.
     * When waitingRoomEnabled = true, participants start as PENDING until the host
     * explicitly admits or denies them.
     */
    @Enumerated(EnumType.STRING)
    @Column(name = "waiting_room_status", length = 20)
    @Builder.Default
    private WaitingRoomStatus waitingRoomStatus = WaitingRoomStatus.ADMITTED;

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