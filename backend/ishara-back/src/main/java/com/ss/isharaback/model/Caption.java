package com.ss.isharaback.model;

import com.ss.isharaback.dto.CaptionSegment;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.OffsetDateTime;
import java.util.List;

@Entity
@Table(
        name = "captions",
        indexes = {
                @Index(name = "idx_captions_meeting_id", columnList = "meeting_id"),
                @Index(name = "idx_captions_user_id", columnList = "user_id")
        }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Caption {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "meeting_id", nullable = false)
    private Meeting meeting;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "user_id")
    private User user;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "language", referencedColumnName = "code", nullable = false)
    private Language language;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "caption_data", columnDefinition = "jsonb")
    private List<CaptionSegment> captionData;

    @CreationTimestamp
    @Column(name = "generated_at", nullable = false, updatable = false)
    private OffsetDateTime generatedAt;

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof Caption caption)) return false;
        return id != null && id.equals(caption.id);
    }

    @Override
    public int hashCode() {
        return getClass().hashCode();
    }
}
