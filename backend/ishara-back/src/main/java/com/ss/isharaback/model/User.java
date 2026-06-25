package com.ss.isharaback.model;

import com.ss.isharaback.model.base.BaseEntity;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.ColumnDefault;

import java.util.HashSet;
import java.util.Set;

@Entity
@Table(
        name = "users",
        indexes = {
                @Index(name = "idx_users_email", columnList = "email"),
                @Index(name = "idx_users_username", columnList = "name")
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

    @Column(name = "name", nullable = false, length = 100)
    private String name;

    @Column(name = "email", nullable = false, unique = true, length = 100)
    private String email;

    @Column(name = "password_hash")              // nullable: null for Google-only users until they set one
    private String passwordHash;

    @Column(name = "google_id", unique = true, length = 64)
    private String googleId;                      // Google `sub`; null for local-only users

    @Column(name = "google_picture_url", length = 500)
    private String googlePictureUrl;              // source URL of the auto-ingested Google avatar;
                                                  // null => no auto-avatar / user uploaded their own

    @Column(name = "email_verified", nullable = false)
    @ColumnDefault("false")
    @Builder.Default
    private boolean emailVerified = false;

    @Column(name = "image_path", length = 500)
    private String imagePath;

    @Column(name = "bio", length = 150)
    private String bio;

    @Column(name = "role", length = 50)
    private String role;

    @Column(name = "organization", length = 100)
    private String organization;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "preferred_sign_language", referencedColumnName = "code")
    private Language preferredSignLanguage;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "preferred_caption_language", referencedColumnName = "code", nullable = false)
    private Language preferredCaptionLanguage;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "preferred_spoken_language", referencedColumnName = "code", nullable = false)
    private Language preferredSpokenLanguage;

    // One-to-Many relationships with lazy loading for performance
    @OneToMany(mappedBy = "host", fetch = FetchType.LAZY, cascade = CascadeType.ALL)
    @Builder.Default
    private Set<Meeting> hostedMeetings = new HashSet<>();

    @OneToMany(mappedBy = "user", fetch = FetchType.LAZY)
    @Builder.Default
    private Set<MeetingParticipant> participants = new HashSet<>();

    @OneToMany(mappedBy = "requester", fetch = FetchType.LAZY)
    @Builder.Default
    private Set<SignLanguageRequest> signLanguageRequests = new HashSet<>();

    @Override
    public boolean equals(Object o) {
        if (this == o)
            return true;
        if (!(o instanceof User user))
            return false;
        return id != null && id.equals(user.id);
    }

    @Override
    public int hashCode() {
        return getClass().hashCode();
    }
}