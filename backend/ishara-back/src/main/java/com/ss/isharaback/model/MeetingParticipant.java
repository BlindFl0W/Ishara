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
@IdClass(MeetingParticipant.MeetingParticipantId.class)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class MeetingParticipant {

    @Id
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "meeting_id", nullable = false)
    private Meeting meeting;

    @Id
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "user_id", nullable = false)
    private User user;

    @Enumerated(EnumType.STRING)
    @Column(name = "role", length = 20)
    @Builder.Default
    private ParticipantRole role = ParticipantRole.PARTICIPANT;

    @Column(name = "joined_at")
    private OffsetDateTime joinedAt;

    @Column(name = "left_at")
    private OffsetDateTime leftAt;

    // Composite key class
    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class MeetingParticipantId implements Serializable {
        private Long meeting;
        private Long user;

        @Override
        public boolean equals(Object o) {
            if (this == o) return true;
            if (!(o instanceof MeetingParticipantId that)) return false;
            return meeting.equals(that.meeting) && user.equals(that.user);
        }

        @Override
        public int hashCode() {
            return meeting.hashCode() + user.hashCode();
        }
    }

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