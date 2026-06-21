package com.ss.isharaback.util;

import com.ss.isharaback.exception.InvalidFileException;
import org.springframework.stereotype.Component;

/**
 * Single place for all user-/worker-supplied text sanitization.
 * <p>
 * Two public entry-points share a private stripping helper:
 * <ul>
 *   <li>{@link #sanitizeTitle} — strips HTML/script tags, normalizes whitespace, caps at 255.</li>
 *   <li>{@link #sanitizeResultText} — strips control characters, caps at 5 000 chars.</li>
 * </ul>
 */
@Component
public class TextSanitizer {

    private static final int MAX_TITLE_LENGTH = 255;
    private static final int MAX_TEXT_LENGTH  = 5_000;

    /**
     * Sanitizes a user-supplied video title.
     * Returns {@code null} when the title is blank after cleaning.
     *
     * @throws InvalidFileException if the cleaned title exceeds 255 characters
     */
    public String sanitizeTitle(String title) {
        if (title == null) {
            return null;
        }
        // Strip HTML/script tags and collapse newlines to spaces
        String cleaned = title.strip()
                .replaceAll("<[^>]*>", "")
                .replaceAll("[\\r\\n]+", " ");
        if (cleaned.isBlank()) {
            return null;
        }
        if (cleaned.length() > MAX_TITLE_LENGTH) {
            throw new InvalidFileException("Video title must not exceed 255 characters");
        }
        return cleaned;
    }

    /**
     * Sanitizes worker-supplied result text.
     * Strips C0/C1 control characters while preserving common whitespace (CR, LF, TAB),
     * then caps the result at {@value #MAX_TEXT_LENGTH} characters.
     *
     * @return sanitized string, or {@code null} if the input is {@code null}
     */
    public String sanitizeResultText(String text) {
        if (text == null) {
            return null;
        }
        String cleaned = stripControls(text).strip();
        return cleaned.length() > MAX_TEXT_LENGTH ? cleaned.substring(0, MAX_TEXT_LENGTH) : cleaned;
    }

    // ── private helpers ───────────────────────────────────────────────────────

    /** Removes control characters while keeping CR, LF, and TAB. */
    private String stripControls(String s) {
        return s.replaceAll("[\\p{Cntrl}&&[^\\r\\n\\t]]", "");
    }
}
