package com.ss.isharaback.service;

import com.google.api.client.googleapis.auth.oauth2.GoogleAuthorizationCodeTokenRequest;
import com.google.api.client.googleapis.auth.oauth2.GoogleTokenResponse;
import com.google.api.client.http.javanet.NetHttpTransport;
import com.google.api.client.json.gson.GsonFactory;
import com.google.api.client.util.DateTime;
import com.google.api.services.calendar.Calendar;
import com.google.api.services.calendar.model.Event;
import com.google.api.services.calendar.model.EventAttendee;
import com.google.api.services.calendar.model.EventDateTime;
import com.google.auth.http.HttpCredentialsAdapter;
import com.google.auth.oauth2.UserCredentials;
import com.ss.isharaback.exception.BadRequestException;
import com.ss.isharaback.exception.ResourceNotFoundException;
import com.ss.isharaback.model.GoogleCalendarCredential;
import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.User;
import com.ss.isharaback.repository.GoogleCalendarCredentialRepository;
import com.ss.isharaback.repository.UserRepository;
import com.ss.isharaback.util.SecurityUtils;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.List;

/**
 * Server-side Google Calendar integration. Holds a per-user refresh token (obtained via
 * an OAuth auth-code consent) and creates/deletes Calendar events on the host's behalf.
 * Event create/delete are best-effort and must never fail the surrounding meeting flow.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class GoogleCalendarService {

    private final GoogleCalendarCredentialRepository credentialRepository;
    private final UserRepository userRepository;

    @Value("${google.oauth.client-id:}")
    private String clientId;

    @Value("${google.oauth.client-secret:}")
    private String clientSecret;

    @Value("${google.calendar.redirect-uri:postmessage}")
    private String redirectUri;

    @Value("${google.calendar.application-name:Ishara}")
    private String applicationName;

    @Value("${app.frontend-base-url:http://localhost:5173}")
    private String frontendBaseUrl;

    private static final NetHttpTransport HTTP = new NetHttpTransport();
    private static final GsonFactory JSON = GsonFactory.getDefaultInstance();
    private static final String TOKEN_URL = "https://oauth2.googleapis.com/token";

    public record GoogleEventResult(String eventId, String htmlLink) {}

    // ─── Internal helpers ────────────────────────────────────────────────────

    private User currentUser() {
        String email = SecurityUtils.getCurrentUsername();
        return userRepository.findByEmail(email)
                .orElseThrow(() -> new ResourceNotFoundException("User not found"));
    }

    // ─── Public API ──────────────────────────────────────────────────────────

    @Transactional(readOnly = true)
    public boolean isConnected() {
        return credentialRepository.findByUser(currentUser()).isPresent();
    }

    /**
     * Exchange an OAuth auth code for a refresh token and store it for the current user.
     * Uses {@code redirect_uri=postmessage} (the @react-oauth/google auth-code popup convention).
     */
    @Transactional
    public void connect(String authCode) {
        if (clientId.isBlank() || clientSecret.isBlank()) {
            throw new BadRequestException("Google Calendar is not configured on the server");
        }
        User user = currentUser();
        try {
            GoogleTokenResponse token = new GoogleAuthorizationCodeTokenRequest(
                    HTTP, JSON, TOKEN_URL, clientId, clientSecret, authCode, redirectUri).execute();

            String refreshToken = token.getRefreshToken();
            GoogleCalendarCredential cred = credentialRepository.findByUser(user).orElse(null);

            // Google only returns a refresh token on the FIRST consent (or with prompt=consent).
            if (refreshToken == null || refreshToken.isBlank()) {
                if (cred != null) return; // already connected — keep the existing token
                throw new BadRequestException(
                        "Google did not return a refresh token. Please disconnect and reconnect, granting access.");
            }
            if (cred == null) {
                cred = GoogleCalendarCredential.builder().user(user).build();
            }
            cred.setRefreshToken(refreshToken);
            cred.setScope(token.getScope());
            credentialRepository.save(cred);
            log.info("Google Calendar connected for user {}", user.getEmail());

        } catch (BadRequestException e) {
            throw e;
        } catch (Exception e) {
            log.error("Google Calendar token exchange failed for user {}: {}", user.getEmail(), e.getMessage());
            throw new BadRequestException("Could not connect Google Calendar: " + e.getMessage());
        }
    }

    @Transactional
    public void disconnect() {
        credentialRepository.findByUser(currentUser()).ifPresent(credentialRepository::delete);
    }

    /**
     * Best-effort: create a Calendar event on the host's primary calendar.
     * Returns {@code null} if the host has no stored credential or the API call fails. Never throws.
     */
    public GoogleEventResult createEventForMeeting(User host, Meeting meeting, List<String> attendeeEmails) {
        GoogleCalendarCredential cred = credentialRepository.findByUser(host).orElse(null);
        if (cred == null) return null;
        try {
            Calendar calendar = buildClient(cred.getRefreshToken());

            String joinUrl = frontendBaseUrl + "/meeting/" + meeting.getMeetingCode();
            String desc = (meeting.getDescription() == null || meeting.getDescription().isBlank())
                    ? "" : meeting.getDescription() + "\n\n";
            desc += "Join the Ishara meeting: " + joinUrl;

            OffsetDateTime end = meeting.getEndTime() != null
                    ? meeting.getEndTime()
                    : meeting.getStartTime().plusHours(1);

            Event event = new Event()
                    .setSummary(meeting.getTitle())
                    .setDescription(desc)
                    .setStart(toEventDateTime(meeting.getStartTime()))
                    .setEnd(toEventDateTime(end));

            if (attendeeEmails != null && !attendeeEmails.isEmpty()) {
                event.setAttendees(attendeeEmails.stream()
                        .filter(e -> e != null && !e.isBlank())
                        .map(e -> new EventAttendee().setEmail(e.trim()))
                        .toList());
            }

            Event created = calendar.events().insert("primary", event)
                    .setSendUpdates("all")
                    .execute();

            log.info("Created Google Calendar event {} for meeting {}", created.getId(), meeting.getMeetingCode());
            return new GoogleEventResult(created.getId(), created.getHtmlLink());

        } catch (Exception e) {
            log.warn("Failed to create Google Calendar event for meeting {}: {}",
                    meeting.getMeetingCode(), e.getMessage());
            return null;
        }
    }

    /**
     * Best-effort: delete the meeting's linked Calendar event.
     * No-op if the meeting has no event id or the host has no credential. Never throws.
     */
    public void deleteEventForMeeting(User host, Meeting meeting) {
        if (meeting.getGoogleEventId() == null) return;
        GoogleCalendarCredential cred = credentialRepository.findByUser(host).orElse(null);
        if (cred == null) return;
        try {
            buildClient(cred.getRefreshToken())
                    .events().delete("primary", meeting.getGoogleEventId())
                    .setSendUpdates("all")
                    .execute();
            log.info("Deleted Google Calendar event {} for meeting {}",
                    meeting.getGoogleEventId(), meeting.getMeetingCode());
        } catch (Exception e) {
            log.warn("Failed to delete Google Calendar event {} for meeting {}: {}",
                    meeting.getGoogleEventId(), meeting.getMeetingCode(), e.getMessage());
        }
    }

    // ─── Private helpers ─────────────────────────────────────────────────────

    private Calendar buildClient(String refreshToken) {
        UserCredentials credentials = UserCredentials.newBuilder()
                .setClientId(clientId)
                .setClientSecret(clientSecret)
                .setRefreshToken(refreshToken)
                .build();
        return new Calendar.Builder(HTTP, JSON, new HttpCredentialsAdapter(credentials))
                .setApplicationName(applicationName)
                .build();
    }

    private EventDateTime toEventDateTime(OffsetDateTime t) {
        return new EventDateTime()
                .setDateTime(new DateTime(t.toInstant().toEpochMilli()))
                .setTimeZone("UTC");
    }
}
