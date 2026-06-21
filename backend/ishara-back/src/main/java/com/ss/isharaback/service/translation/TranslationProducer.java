package com.ss.isharaback.service.translation;

import com.ss.isharaback.config.RabbitMQConfig;
import com.ss.isharaback.dto.translation.CeleryMessage;
import com.ss.isharaback.dto.translation.TranslationMessage;
import lombok.RequiredArgsConstructor;

import lombok.extern.slf4j.Slf4j;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
@Slf4j
public class TranslationProducer {

    private final RabbitTemplate rabbitTemplate;

    /**
     * Publishes a translation job to the RabbitMQ queue for async processing in Celery format.
     */
    public void sendTranslationRequest(TranslationMessage message) {
        String taskId = java.util.UUID.randomUUID().toString();
        log.info("Publishing translation job to Celery: taskId={}, translationId={}, videoKey={}",
                taskId, message.getTranslationId(), message.getVideoObjectKey());

        CeleryMessage<TranslationMessage> celeryMessage = CeleryMessage.<TranslationMessage>builder()
                .task("ishara_worker.tasks.process_translation")
                .id(taskId)
                .args(java.util.List.of())
                .kwargs(message)
                .build();

        rabbitTemplate.convertAndSend(
                RabbitMQConfig.EXCHANGE,
                RabbitMQConfig.ROUTING_KEY,
                celeryMessage
        );
    }

}
