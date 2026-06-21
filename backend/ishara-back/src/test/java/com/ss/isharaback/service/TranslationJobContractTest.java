package com.ss.isharaback.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ss.isharaback.dto.translation.TranslationMessage;
import com.ss.isharaback.service.translation.TranslationProducer;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.amqp.rabbit.core.RabbitTemplate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

/**
 * Guards the backend→worker job contract: the Celery v1 envelope the {@link TranslationProducer}
 * publishes must match what the Python worker's {@code process_translation} expects
 * (see ai/production/README.md "Job contract" and ai/production/tests/test_contract.py).
 */
class TranslationJobContractTest {

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void publishesCeleryEnvelopeMatchingWorkerContract() {
        RabbitTemplate rabbitTemplate = mock(RabbitTemplate.class);
        TranslationProducer producer = new TranslationProducer(rabbitTemplate);

        TranslationMessage message = TranslationMessage.builder()
                .translationId(42L)
                .videoObjectKey("users/1/videos/abc.mp4")
                .sourceLanguageCode("ARSL")
                .targetLanguageCode("ar")
                .build();

        producer.sendTranslationRequest(message);

        ArgumentCaptor<Object> captor = ArgumentCaptor.forClass(Object.class);
        verify(rabbitTemplate).convertAndSend(
                eq("translation.exchange"), eq("translation.process"), captor.capture());

        JsonNode root = objectMapper.valueToTree(captor.getValue());
        assertThat(root.get("task").asText()).isEqualTo("ishara_worker.tasks.process_translation");
        assertThat(root.get("id").asText()).isNotBlank();
        assertThat(root.get("args").size()).isZero();

        JsonNode kwargs = root.get("kwargs");
        assertThat(kwargs.has("schemaVersion")).isTrue();
        assertThat(kwargs.has("translationId")).isTrue();
        assertThat(kwargs.has("videoObjectKey")).isTrue();
        assertThat(kwargs.has("sourceLanguageCode")).isTrue();
        assertThat(kwargs.has("targetLanguageCode")).isTrue();
        assertThat(kwargs.get("schemaVersion").asInt()).isEqualTo(TranslationMessage.CURRENT_SCHEMA_VERSION);
        assertThat(kwargs.get("translationId").asLong()).isEqualTo(42L);
    }
}
