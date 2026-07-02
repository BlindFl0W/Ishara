package com.ss.isharaback.model;

import com.ss.isharaback.model.enums.CaptionSource;
import jakarta.persistence.*;
import lombok.*;

import org.hibernate.annotations.ColumnDefault;
import org.hibernate.annotations.CreationTimestamp;

import java.time.OffsetDateTime;

/**
 * One finalized caption utterance — a single continuous stretch of speech,
 * attributed to the
 * speaker and stamped with the language it was spoken in.
 * <p>
 * Written by the caption agent's persistence callback (one row per utterance).
 * This replaced the
 * old file/subtitle-style design (a JSONB list of {@code {start,end,text}}
 * segments per recording),
 * which did not fit the live, per-speaker transcription pipeline.
 */
@Entity
@Table(name = "captions", indexes = {
        @Index(name = "idx_captions_meeting_id", columnList = "meeting_id"),
        @Index(name = "idx_captions_user_id", columnList = "user_id")
})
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

    /** The participant who spoke this utterance. */
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id", nullable = false)
    private User speaker;

    /**
     * The language the utterance was spoken in (= the speaker's
     * spokenLanguageCode).
     */
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "spoken_language", referencedColumnName = "code", nullable = false)
    private Language spokenLanguage;

    /**
     * Whether this row came from speech recognition (ASR) or sign-language
     * recognition (SLR).
     */
    @Enumerated(EnumType.STRING)
    @Column(name = "source", nullable = false, length = 10)
    @ColumnDefault("'ASR'")
    private CaptionSource source;

    @Column(name = "text", nullable = false, columnDefinition = "text")
    private String text;

    /**
     * When the utterance was spoken (finalized by the agent), not when the row was
     * inserted.
     */
    @Column(name = "spoken_at", nullable = false)
    private OffsetDateTime spokenAt;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    @Override
    public boolean equals(Object o) {
        if (this == o)
            return true;
        if (!(o instanceof Caption caption))
            return false;
        return id != null && id.equals(caption.id);
    }

    @Override
    public int hashCode() {
        return getClass().hashCode();
    }
}
