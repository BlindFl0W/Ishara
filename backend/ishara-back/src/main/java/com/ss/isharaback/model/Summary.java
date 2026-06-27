package com.ss.isharaback.model;

import com.ss.isharaback.model.enums.SummaryLanguage;
import com.ss.isharaback.model.enums.SummaryStatus;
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

    /** Job lifecycle — drives the frontend's Generating…/Ready/Failed states. */
    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    @Builder.Default
    private SummaryStatus status = SummaryStatus.QUEUED;

    /** Target language the host chose for this summary. */
    @Enumerated(EnumType.STRING)
    @Column(name = "language", length = 10)
    private SummaryLanguage language;

    @Column(name = "summary_text", columnDefinition = "TEXT")
    private String summaryText;

    /** Populated when {@code status = FAILED} (e.g. empty transcript, model error). */
    @Column(name = "error_message", columnDefinition = "TEXT")
    private String errorMessage;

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