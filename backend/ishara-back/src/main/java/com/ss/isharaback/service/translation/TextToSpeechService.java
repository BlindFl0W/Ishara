package com.ss.isharaback.service.translation;

import org.jetbrains.annotations.NotNull;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestTemplate;
import lombok.extern.slf4j.Slf4j;
import java.util.Map;
import java.util.HashMap;

@Service
@Slf4j
public class TextToSpeechService {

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
        // Fallback or mapping might be needed if languageCode doesn't perfectly match Google's format, 
        // but typically passing "en" or "ar" defaults correctly in Google's API.
        voice.put("languageCode", languageCode);

        Map<String, Object> audioConfig = new HashMap<>();
        audioConfig.put("audioEncoding", "MP3");

        Map<String, Object> requestBody = new HashMap<>();
        requestBody.put("input", input);
        requestBody.put("voice", voice);
        requestBody.put("audioConfig", audioConfig);
        return requestBody;
    }
}
