package com.ss.isharaback.model;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;

import java.time.OffsetDateTime;

/**
 * Persists individual chat messages sent during a meeting in real-time.
 * Distinct from Recording.chatLog (which is an archived JSONB snapshot);
 * this entity enables live querying, pagination, and delivery-on-reconnect.
 */
@Entity
@Table(
        name = "meeting_chats",
        indexes = {
                @Index(name = "idx_meeting_chats_meeting_id", columnList = "meeting_id"),
                @Index(name = "idx_meeting_chats_sender_id", columnList = "sender_id"),
                @Index(name = "idx_meeting_chats_sent_at", columnList = "sent_at")
        }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class MeetingChat {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "meeting_id", nullable = false)
    private Meeting meeting;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "sender_id", nullable = false)
    private User sender;

    /**
     * Denormalized sender display name for fast reads without joining users table.
     */
    @Column(name = "sender_name", nullable = false, length = 100)
    private String senderName;

    @Column(name = "message", nullable = false, columnDefinition = "TEXT")
    private String message;

    @CreationTimestamp
    @Column(name = "sent_at", nullable = false, updatable = false)
    private OffsetDateTime sentAt;

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof MeetingChat that)) return false;
        return id != null && id.equals(that.id);
    }

    @Override
    public int hashCode() {
        return getClass().hashCode();
    }
}
