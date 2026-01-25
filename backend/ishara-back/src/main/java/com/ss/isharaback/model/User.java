package com.ss.isharaback.model;

import com.ss.isharaback.model.base.BaseEntity;
import jakarta.persistence.*;
import lombok.*;

import java.util.HashSet;
import java.util.Set;

@Entity
@Table(
        name = "users",
        indexes = {
                @Index(name = "idx_users_email", columnList = "email"),
                @Index(name = "idx_users_username", columnList = "username")
        }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class User extends BaseEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "username", nullable = false, unique = true, length = 50)
    private String username;

    @Column(name = "email", nullable = false, unique = true, length = 100)
    private String email;

    @Column(name = "password_hash", nullable = false)
    private String passwordHash;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "preferred_sign_language", referencedColumnName = "code")
    private Language preferredSignLanguage;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "preferred_caption_language", referencedColumnName = "code")
    private Language preferredCaptionLanguage;

    // One-to-Many relationships with lazy loading for performance
    @OneToMany(mappedBy = "host", fetch = FetchType.LAZY, cascade = CascadeType.ALL)
    @Builder.Default
    private Set<Meeting> hostedMeetings = new HashSet<>();

    @OneToMany(mappedBy = "user", fetch = FetchType.LAZY)
    @Builder.Default
    private Set<MeetingParticipant> participations = new HashSet<>();

    @OneToMany(mappedBy = "requester", fetch = FetchType.LAZY)
    @Builder.Default
    private Set<SignLanguageRequest> signLanguageRequests = new HashSet<>();

    // Helper methods
    public void addHostedMeeting(Meeting meeting) {
        hostedMeetings.add(meeting);
        meeting.setHost(this);
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof User user)) return false;
        return id != null && id.equals(user.id);
    }

    @Override
    public int hashCode() {
        return getClass().hashCode();
    }
}