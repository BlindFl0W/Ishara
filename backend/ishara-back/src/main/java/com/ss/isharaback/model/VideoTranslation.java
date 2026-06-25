package com.ss.isharaback.model;

import com.ss.isharaback.model.base.BaseEntity;
import com.ss.isharaback.model.enums.TranslationStatus;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.util.List;

@Entity
@Table(
        name = "video_translations",
        indexes = {
                @Index(name = "idx_translations_user_id", columnList = "user_id")
        }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class VideoTranslation extends BaseEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id", nullable = false)
    private User uploader;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "source_sign_language", referencedColumnName = "code", nullable = false)
    private Language sourceSignLanguage;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
<<<<<<< HEAD
    @JoinColumn(name = "target_spoken_language", referencedColumnName = "code", nullable = false)
    private Language targetOutputLanguage;
=======
    @JoinColumn(name = "target_caption_language", referencedColumnName = "code", nullable = false)
    private Language targetCaptionLanguage;
>>>>>>> main

    @Column(name = "video_title")
    private String videoTitle;

    @Column(name = "video_path")
    private String videoPath;

    /** Declared upload size in bytes (set at init); used for per-user daily byte quotas. */
    @Column(name = "size_bytes")
    private Long sizeBytes;

    @Column(name = "source_text", columnDefinition = "TEXT")
    private String sourceText;

    @Column(name = "translated_text", columnDefinition = "TEXT")
    private String translatedText;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "glosses", columnDefinition = "jsonb")
    private List<String> glosses;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", length = 20, nullable = false)
    @Builder.Default
    private TranslationStatus status = TranslationStatus.PENDING;

    @Column(name = "error_message", columnDefinition = "TEXT")
    private String errorMessage;

    @Column(name = "processing_time_ms")
    private Long processingTimeMs;

    /** Delivery id of the result callback that set the terminal status — used to ignore duplicates. */
    @Column(name = "result_delivery_id", length = 64)
    private String resultDeliveryId;

    /** Current processing stage reported by the worker (e.g. EXTRACTING, RECOGNIZING, TRANSLATING). */
    @Column(name = "stage", length = 32)
    private String stage;

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof VideoTranslation that)) return false;
        return id != null && id.equals(that.id);
    }

    @Override
    public int hashCode() {
        return getClass().hashCode();
    }
}