package com.ss.isharaback.service.meeting;

import com.ss.isharaback.dto.meeting.KnockMeetingResponse;
import com.ss.isharaback.model.enums.KnockStatus;
import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.User;
import com.ss.isharaback.service.LiveKitService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

/**
 * Builds LiveKit access tokens and the JOINED response carrying the user's saved
 * sign/caption language preferences. Single source of token construction shared by the
 * knock/admit path (which needs the full {@link KnockMeetingResponse}) and the
 * instant/start paths (which need the raw token plus the language codes).
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class ParticipantTokenFactory {

    private final LiveKitService liveKitService;

    /** The user's saved sign/caption language codes, embedded in the LiveKit token. */
    public record LanguagePrefs(String signLanguageCode, String captionLanguageCode, String spokenLanguageCode) {}

    public LanguagePrefs languagePrefs(User user) {
        return new LanguagePrefs(signCode(user), captionCode(user), spokenCode(user));
    }

    /** Mint a LiveKit JWT for the given user/role, embedding their language prefs. */
    public String mintToken(String meetingCode, User user, boolean isHost, LanguagePrefs prefs) {
        return liveKitService.generateToken(
                meetingCode,
                String.valueOf(user.getId()),
                user.getName(),
                liveKitService.buildParticipantMetadata(
                        prefs.signLanguageCode(),
                        prefs.captionLanguageCode(),
                        prefs.spokenLanguageCode()),
                isHost,
                true // screen share permitted at token level; room metadata governs runtime
        );
    }

    /**
     * Build a JOINED response with a freshly generated LiveKit token for the given user.
     * Shared by the knock (synchronous admit) and admitParticipant (token pushed over the
     * socket) paths.
     */
    public KnockMeetingResponse buildJoinedResponse(Meeting meeting, User user, boolean isHost) {
        LanguagePrefs prefs = languagePrefs(user);
        String token = mintToken(meeting.getMeetingCode(), user, isHost, prefs);

        log.info("Issued LiveKit {} token for user {} to join meeting {}",
                isHost ? "HOST" : "PARTICIPANT", user.getName(), meeting.getMeetingCode());

        return KnockMeetingResponse.builder()
                .token(token)
                .url(liveKitService.getClientUrl())
                .status(KnockStatus.JOINED)
                .isHost(isHost)
                .signLanguageCode(prefs.signLanguageCode())
                .captionLanguageCode(prefs.captionLanguageCode())
                .spokenLanguageCode(prefs.spokenLanguageCode())
                .build();
    }

    private String signCode(User user) {
        return user.getPreferredSignLanguage() == null ? null : user.getPreferredSignLanguage().getCode();
    }

    private String captionCode(User user) {
        return user.getPreferredCaptionLanguage() == null ? null : user.getPreferredCaptionLanguage().getCode();
    }

    private String spokenCode(User user) {
        return user.getPreferredSpokenLanguage() == null ? null : user.getPreferredSpokenLanguage().getCode();
    }
}
