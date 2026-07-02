package com.ss.isharaback.service.translation;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Guards the voice-locale resolution that fixes the "Voice '' does not exist" 400 from Google TTS:
 * the source "Listen" button forwards a <em>sign</em>-language code (e.g. {@code ArSL}), which is not
 * a spoken-language voice locale and must be mapped before reaching the API.
 */
class TextToSpeechServiceTest {

    private final TextToSpeechService service = new TextToSpeechService("dummy-key");

    @Test
    void mapsSignLanguageCodesToSpokenLocale() {
        assertThat(service.resolveSpeechLocale("ArSL")).isEqualTo("ar");
        assertThat(service.resolveSpeechLocale("ASL")).isEqualTo("en");
    }

    @Test
    void mappingIsCaseInsensitiveAndTrimmed() {
        assertThat(service.resolveSpeechLocale("arsl")).isEqualTo("ar");
        assertThat(service.resolveSpeechLocale(" ARSL ")).isEqualTo("ar");
    }

    @Test
    void passesThroughRealSpokenLocales() {
        assertThat(service.resolveSpeechLocale("ar")).isEqualTo("ar");
        assertThat(service.resolveSpeechLocale("en")).isEqualTo("en");
        assertThat(service.resolveSpeechLocale("fr")).isEqualTo("fr");
    }

    @Test
    void rejectsBlankLanguageCode() {
        assertThatThrownBy(() -> service.resolveSpeechLocale("  "))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
