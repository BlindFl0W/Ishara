package com.ss.isharaback.dto.caption;

import java.time.OffsetDateTime;

/**
 * One finalized sign-language translation reported by the sign agent's persistence callback.
 * The agent POSTs a batch ({@code List<SignTranslationCallbackRequest>}) to
 * {@code POST /internal/meetings/{code}/sign-translations}.
 * <p>
 * Unlike a speech caption there is no spoken-language code: the sign model always emits MSA
 * Arabic text, so the backend tags these rows with the Arabic Sign Language ({@code ArSL}) code.
 *
 * @param signerUserId backend user id of the signer (= LiveKit participant identity)
 * @param text         the finalized translated text (MSA Arabic)
 * @param producedAt   when the translation was finalized (UTC)
 */
public record SignTranslationCallbackRequest(
        Long signerUserId,
        String text,
        OffsetDateTime producedAt) {
}
