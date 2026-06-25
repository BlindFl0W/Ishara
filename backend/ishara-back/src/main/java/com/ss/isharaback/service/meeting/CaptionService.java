package com.ss.isharaback.service.meeting;

import com.ss.isharaback.dto.caption.CaptionCallbackRequest;
import com.ss.isharaback.model.Caption;
import com.ss.isharaback.model.Language;
import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.User;
import com.ss.isharaback.repository.CaptionRepository;
import com.ss.isharaback.repository.LanguageRepository;
import com.ss.isharaback.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;

/**
 * Persists finalized caption utterances reported by the caption agent — one row per utterance.
 * <p>
 * Persistence is decoupled from the live display path (agent → LiveKit transcription → client),
 * so it is best-effort: an utterance whose speaker or language cannot be resolved is skipped and
 * logged rather than failing the whole batch, and a brief outage here never affects live captions.
 */
@Service
@RequiredArgsConstructor
@Slf4j
@Transactional
public class CaptionService {

    private final CaptionRepository captionRepository;
    private final MeetingAccess meetingAccess;
    private final UserRepository userRepository;
    private final LanguageRepository languageRepository;

    /**
     * Record a batch of finalized utterances for a meeting.
     *
     * @return the number of rows actually persisted (skipped utterances are excluded)
     */
    public int record(String meetingCode, List<CaptionCallbackRequest> utterances) {
        if (utterances == null || utterances.isEmpty()) {
            return 0;
        }
        Meeting meeting = meetingAccess.getMeetingByCode(meetingCode);

        List<Caption> rows = new ArrayList<>(utterances.size());
        for (CaptionCallbackRequest u : utterances) {
            if (u.text() == null || u.text().isBlank() || u.speakerUserId() == null) {
                continue;
            }
            User speaker = userRepository.findById(u.speakerUserId()).orElse(null);
            Language language = u.spokenLanguageCode() == null
                    ? null
                    : languageRepository.findById(u.spokenLanguageCode()).orElse(null);
            if (speaker == null || language == null) {
                log.warn("Skipping caption for meeting {}: unknown speaker={} or language={}",
                        meetingCode, u.speakerUserId(), u.spokenLanguageCode());
                continue;
            }
            rows.add(Caption.builder()
                    .meeting(meeting)
                    .speaker(speaker)
                    .spokenLanguage(language)
                    .text(u.text())
                    .spokenAt(u.spokenAt() != null ? u.spokenAt() : OffsetDateTime.now())
                    .build());
        }

        captionRepository.saveAll(rows);
        log.debug("Persisted {}/{} caption utterances for meeting {}", rows.size(), utterances.size(), meetingCode);
        return rows.size();
    }
}
