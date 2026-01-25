package com.ss.isharaback.model;

import com.ss.isharaback.dto.ChatMessage;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.OffsetDateTime;
import java.util.List;

@Entity
@Table(
        name = "recordings",
        indexes = {
                @Index(name = "idx_recordings_meeting_id", columnList = "meeting_id")
        }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Recording {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "meeting_id", nullable = false)
    private Meeting meeting;

    @Column(name = "video_path")
    private String videoPath;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "chat_log", columnDefinition = "jsonb")
    private List<ChatMessage> captionData;

    @CreationTimestamp
    @Column(name = "recorded_at", nullable = false, updatable = false)
    private OffsetDateTime recordedAt;

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof Recording recording)) return false;
        return id != null && id.equals(recording.id);
    }

    @Override
    public int hashCode() {
        return getClass().hashCode();
    }
}