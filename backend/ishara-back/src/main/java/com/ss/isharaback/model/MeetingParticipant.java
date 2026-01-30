package com.ss.isharaback.model;

import com.ss.isharaback.model.enums.ParticipantRole;
import jakarta.persistence.*;
import lombok.*;

import java.io.Serializable;
import java.time.OffsetDateTime;

@Entity
@Table(
        name = "meeting_participants",
        indexes = {
                @Index(name = "idx_participants_meeting_id", columnList = "meeting_id"),
                @Index(name = "idx_participants_user_id", columnList = "user_id")
        }
)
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

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof MeetingParticipant that)) return false;
        return meeting != null && meeting.equals(that.meeting) &&
                user != null && user.equals(that.user);
    }

    @Override
    public int hashCode() {
        return getClass().hashCode();
    }
}