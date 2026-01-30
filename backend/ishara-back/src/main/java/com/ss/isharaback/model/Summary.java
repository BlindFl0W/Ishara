package com.ss.isharaback.model;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;

import java.time.OffsetDateTime;

@Entity
@Table(
        name = "summaries",
        indexes = {
                @Index(name = "idx_summaries_meeting_id", columnList = "meeting_id")
        }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Summary {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "meeting_id", nullable = false)
    private Meeting meeting;

    @Column(name = "summary_text", columnDefinition = "TEXT")
    private String summaryText;

    @Column(name = "summary_file_path")
    private String summaryFilePath;

    @CreationTimestamp
    @Column(name = "generated_at", nullable = false, updatable = false)
    private OffsetDateTime generatedAt;

    @Column(name = "ai_model_used", length = 50)
    private String aiModelUsed;

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof Summary summary)) return false;
        return id != null && id.equals(summary.id);
    }

    @Override
    public int hashCode() {
        return getClass().hashCode();
    }
}