package com.ss.isharaback.dto.caption;

import java.time.OffsetDateTime;

/**
 * One finalized caption utterance reported by the caption agent's persistence callback.
 * The agent POSTs a batch ({@code List<CaptionCallbackRequest>}) to
 * {@code POST /internal/meetings/{code}/captions}.
 *
 * @param speakerUserId      backend user id of the speaker (= LiveKit participant identity)
 * @param spokenLanguageCode the speaker's spoken-language code (selects the ASR model)
 * @param text               the finalized transcript text
 * @param spokenAt           when the utterance was finalized (UTC)
 */
public record CaptionCallbackRequest(
        Long speakerUserId,
        String spokenLanguageCode,
        String text,
        OffsetDateTime spokenAt) {
}
