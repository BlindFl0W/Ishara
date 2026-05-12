package com.ss.isharaback.service;

import com.ss.isharaback.config.RabbitMQConfig;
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
     * Publishes a translation job to the RabbitMQ queue for async processing.
     */
    public void sendTranslationRequest(TranslationMessage message) {
        log.info("Publishing translation job: translationId={}, videoKey={}",
                message.getTranslationId(), message.getVideoObjectKey());

        rabbitTemplate.convertAndSend(
                RabbitMQConfig.EXCHANGE,
                RabbitMQConfig.ROUTING_KEY,
                message
        );
    }
}
