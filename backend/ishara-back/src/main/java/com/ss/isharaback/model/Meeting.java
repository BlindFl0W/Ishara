package com.ss.isharaback.model;

import com.ss.isharaback.model.enums.MeetingAccessType;
import com.ss.isharaback.model.enums.MeetingStatus;
import com.ss.isharaback.model.enums.MeetingType;
import com.ss.isharaback.model.enums.SummaryLanguage;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

@Entity
@Table(
        name = "meetings",
        indexes = {
                @Index(name = "idx_meetings_host_id", columnList = "host_id"),
                @Index(name = "idx_meetings_start_time", columnList = "start_time")
        }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Meeting {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "meeting_code", nullable = false, unique = true, length = 50)
    private String meetingCode;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "host_id", nullable = false)
    private User host;

    @Column(name = "title", nullable = false)
    private String title;

    @Column(name = "description", columnDefinition = "TEXT")
    private String description;

    @Enumerated(EnumType.STRING)
    @Column(name = "type", length = 20)
    private MeetingType type;

    @Column(name = "start_time")
    private OffsetDateTime startTime;

    @Column(name = "end_time")
    private OffsetDateTime endTime;

    @Column(name = "actual_start_time")
    private OffsetDateTime actualStartTime;

    @Column(name = "actual_end_time")
    private OffsetDateTime actualEndTime;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", length = 20)
    @Builder.Default
    private MeetingStatus status = MeetingStatus.READY;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    /**
     * The LiveKit room SID assigned by the SFU when the room is first created.
     * Populated via the {@code room_started} webhook event.
     * Useful for cross-referencing with LiveKit server logs or admin APIs.
     */
    @Column(name = "livekit_room_sid", length = 100)
    private String livekitRoomSid;

    /** Google Calendar event id, set when the host scheduled with calendar sync on. Null otherwise. */
    @Column(name = "google_event_id", length = 255)
    private String googleEventId;

    /** Google Calendar event htmlLink — surfaced on the dashboard scheduled card. */
    @Column(name = "google_event_link", length = 1000)
    private String googleEventLink;

    /**
     * Waiting-room access policy for non-host joiners. {@code ADMIT_FIRST} (default)
     * routes them through the waiting room; {@code OPEN} lets them in directly. This is
     * the single server-side source of truth for the join gate — updated only via the
     * dedicated access-type endpoint (no longer carried in LiveKit room metadata).
     */
    @Enumerated(EnumType.STRING)
    @Column(name = "access_type", length = 20)
    @Builder.Default
    private MeetingAccessType accessType = MeetingAccessType.ADMIT_FIRST;

    /**
     * Whether the host enabled AI summarization for this meeting. While true, the caption demand
     * gate keeps transcription running for the whole meeting (independent of live-caption viewers)
     * so a full transcript is captured; on meeting end this drives the summarization job.
     */
    @Column(name = "summary_enabled", nullable = false)
    @Builder.Default
    private boolean summaryEnabled = false;

    /** Target language the host chose for the summary (null until summary is enabled). */
    @Enumerated(EnumType.STRING)
    @Column(name = "summary_language", length = 10)
    private SummaryLanguage summaryLanguage;

    // Relationships - all lazy loaded for performance
    @OneToMany(mappedBy = "meeting", fetch = FetchType.LAZY, cascade = CascadeType.ALL, orphanRemoval = true)
    @Builder.Default
    private Set<MeetingParticipant> participants = new HashSet<>();

    @OneToMany(mappedBy = "meeting", fetch = FetchType.LAZY, cascade = CascadeType.ALL)
    @Builder.Default
    private Set<Recording> recordings = new HashSet<>();

    @OneToMany(mappedBy = "meeting", fetch = FetchType.LAZY, cascade = CascadeType.ALL)
    @Builder.Default
    private Set<Summary> summaries = new HashSet<>();

    @OneToMany(mappedBy = "meeting", fetch = FetchType.LAZY, cascade = CascadeType.ALL)
    @Builder.Default
    private Set<SignLanguageRequest> signLanguageRequests = new HashSet<>();

    @OneToMany(mappedBy = "meeting", fetch = FetchType.LAZY, cascade = CascadeType.ALL)
    @Builder.Default
    private Set<Caption> captions = new HashSet<>();

    @OneToMany(mappedBy = "meeting", fetch = FetchType.LAZY, cascade = CascadeType.ALL, orphanRemoval = true)
    @Builder.Default
    private List<MeetingChat> chatMessages = new ArrayList<>();

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof Meeting meeting)) return false;
        return id != null && id.equals(meeting.id);
    }

    @Override
    public int hashCode() {
        return getClass().hashCode();
    }
}