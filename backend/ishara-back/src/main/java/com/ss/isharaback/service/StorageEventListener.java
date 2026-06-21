package com.ss.isharaback.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ss.isharaback.config.RabbitMQConfig;
import com.ss.isharaback.service.translation.TranslationUploadService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.stereotype.Component;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;

/**
 * Consumes MinIO bucket-notification events (s3:ObjectCreated) delivered over AMQP and asks the
 * upload service to reconcile any upload that was stored but never committed by the client.
 * Best-effort: malformed events are logged and dropped, never retried into a loop.
 * <p>
 * The listener accepts the raw AMQP {@link Message} rather than a {@code String} to bypass the
 * global {@code JacksonJsonMessageConverter} (configured for Celery job messages). If the converter
 * were applied here it would try to deserialize the MinIO JSON object into a {@code String} and
 * fail with {@code MismatchedInputException} on every upload event. Decoding the body bytes
 * directly and parsing with {@link ObjectMapper} is equivalent and converter-independent.
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class StorageEventListener {

    private final TranslationUploadService uploadService;
    private final ObjectMapper objectMapper;

    @RabbitListener(queues = RabbitMQConfig.STORAGE_EVENTS_QUEUE)
    public void onStorageEvent(Message amqpMessage) {
        try {
            String body = new String(amqpMessage.getBody(), StandardCharsets.UTF_8);
            JsonNode records = objectMapper.readTree(body).path("Records");
            if (!records.isArray()) {
                return;
            }
            for (JsonNode record : records) {
                if (!record.path("eventName").asText("").startsWith("s3:ObjectCreated")) {
                    continue;
                }
                String key = record.path("s3").path("object").path("key").asText(null);
                if (key == null || key.isBlank()) {
                    continue;
                }
                String objectKey = URLDecoder.decode(key, StandardCharsets.UTF_8);
                uploadService.reconcileFromStorageEvent(objectKey);
            }
        } catch (Exception e) {
            log.warn("Failed to handle MinIO storage event: {}", e.getMessage());
        }
    }
}

