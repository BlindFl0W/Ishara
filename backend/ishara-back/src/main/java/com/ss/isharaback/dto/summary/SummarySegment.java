package com.ss.isharaback.dto.summary;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;

/**
 * One line of the assembled meeting transcript sent to the summary worker. The worker converts
 * each segment to the target language according to its {@code source} and {@code languageCode}.
 *
 * @see SummaryMessage
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class SummarySegment implements Serializable {

    /** Seconds from the meeting's start, used only for chronological ordering. */
    private long offsetSeconds;

    /** Display name of the speaker / signer / chat author. */
    private String speakerName;

    /** "ASR" (speech), "SLR" (sign), or "CHAT". */
    private String source;

    /** Language code of this line's text (e.g. EN, EGY, ArSL); null/unknown for chat. */
    private String languageCode;

    private String text;
}
