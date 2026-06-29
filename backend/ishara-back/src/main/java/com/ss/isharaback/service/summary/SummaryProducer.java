package com.ss.isharaback.service.summary;

import com.ss.isharaback.config.RabbitMQConfig;
import com.ss.isharaback.dto.summary.SummaryMessage;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.stereotype.Service;

/**
 * Publishes a meeting-summary job to RabbitMQ for the summary worker to process. Plain JSON
 * (not Celery) — the worker is a standalone consumer, not a Celery app.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class SummaryProducer {

    private final RabbitTemplate rabbitTemplate;

    public void sendSummaryRequest(SummaryMessage message) {
        log.info("Publishing summary job: summaryId={}, meeting={}, segments={}",
                message.getSummaryId(), message.getMeetingCode(),
                message.getSegments() != null ? message.getSegments().size() : 0);
        rabbitTemplate.convertAndSend(
                RabbitMQConfig.SUMMARY_EXCHANGE,
                RabbitMQConfig.SUMMARY_ROUTING_KEY,
                message);
    }
}
