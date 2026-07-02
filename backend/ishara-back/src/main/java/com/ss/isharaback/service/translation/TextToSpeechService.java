package com.ss.isharaback.service.translation;

import com.ss.isharaback.exception.BadRequestException;
import org.jetbrains.annotations.NotNull;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.RestTemplate;
import lombok.extern.slf4j.Slf4j;
import java.util.Locale;
import java.util.Map;
import java.util.HashMap;

@Service
@Slf4j
public class TextToSpeechService {

    /**
     * Google TTS needs a spoken-language BCP-47 locale in {@code voice.languageCode}. Source text in
     * a translation carries the <em>sign</em>-language code (e.g. {@code ArSL}), which is not a voice
     * locale — sending it yields "Voice '' does not exist". Map sign codes to the spoken locale the
     * recognized source text is actually written in. Keys are lower-cased for case-insensitive lookup.
     */
    private static final Map<String, String> SIGN_TO_SPOKEN_LOCALE = Map.of(
            "arsl", "ar",  // Arabic Sign Language  → Arabic speech
            "asl", "en"    // American Sign Language → English speech
    );

    private final String apiKey;
    private final RestTemplate restTemplate;

    public TextToSpeechService(@Value("${google.cloud.api-key}") String apiKey) {
        this.apiKey = apiKey;
        this.restTemplate = new RestTemplate();
    }

    public String synthesizeSpeech(String text, String languageCode) {
        Map<String, Object> requestBody = getStringObjectMap(text, languageCode);

        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);

        HttpEntity<Map<String, Object>> requestEntity = new HttpEntity<>(requestBody, headers);

        String url = "https://texttospeech.googleapis.com/v1/text:synthesize?key=" + apiKey;

        try {
            ResponseEntity<Map> response = restTemplate.postForEntity(url, requestEntity, Map.class);
            if (response.getStatusCode().is2xxSuccessful() && response.getBody() != null) {
                @SuppressWarnings("unchecked")
                Map<String, Object> body = (Map<String, Object>) response.getBody();
                if (body.containsKey("audioContent")) {
                    return (String) body.get("audioContent");
                }
            }
        } catch (HttpStatusCodeException e) {
            // Surface Google's actual reason (e.g. "Voice '' does not exist") instead of hiding it.
            log.error("Google TTS rejected request (status {}) for languageCode '{}': {}",
                    e.getStatusCode(), languageCode, e.getResponseBodyAsString());
            throw new BadRequestException("Text-to-speech failed for language '" + languageCode + "'");
        } catch (Exception e) {
            log.error("Failed to synthesize speech for text: {}", text, e);
            throw new RuntimeException("Failed to generate text-to-speech audio", e);
        }

        return null;
    }

    @NotNull
    private Map<String, Object> getStringObjectMap(String text, String languageCode) {
        if (apiKey == null || apiKey.isBlank()) {
            throw new IllegalStateException("Google Cloud API Key is not configured for TTS.");
        }

        Map<String, Object> input = new HashMap<>();
        input.put("text", text);

        Map<String, Object> voice = new HashMap<>();
        voice.put("languageCode", resolveSpeechLocale(languageCode));

        Map<String, Object> audioConfig = new HashMap<>();
        audioConfig.put("audioEncoding", "MP3");

        Map<String, Object> requestBody = new HashMap<>();
        requestBody.put("input", input);
        requestBody.put("voice", voice);
        requestBody.put("audioConfig", audioConfig);
        return requestBody;
    }

    /**
     * Translate an incoming language code into a spoken-language locale Google TTS can voice.
     * Sign-language codes are mapped to their spoken locale; everything else (real translation
     * locales like {@code ar}, {@code en}, {@code fr}) passes through unchanged.
     */
    String resolveSpeechLocale(String languageCode) {
        if (languageCode == null || languageCode.isBlank()) {
            throw new IllegalArgumentException("languageCode is required for text-to-speech");
        }
        String trimmed = languageCode.trim();
        return SIGN_TO_SPOKEN_LOCALE.getOrDefault(trimmed.toLowerCase(Locale.ROOT), trimmed);
    }
}
