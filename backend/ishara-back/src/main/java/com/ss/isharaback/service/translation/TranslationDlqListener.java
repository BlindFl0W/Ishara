package com.ss.isharaback.service.translation;

import com.ss.isharaback.config.RabbitMQConfig;
import com.ss.isharaback.dto.translation.TranslationMessage;
import lombok.extern.slf4j.Slf4j;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.messaging.handler.annotation.Header;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;

/**
 * Listens to the Dead-Letter Queue (DLQ) for translation jobs that failed to process.
 * <p>
 * Messages land here if:
 * 1. The worker explicitly rejects them (e.g. models missing, corrupt payload).
 * 2. They exhaust their retry limits (e.g. transient MinIO/network failures).
 * <p>
 * For now, this service simply logs a CRITICAL alert to ensure failed jobs do not disappear
 * into a black hole. Future iterations could save these to a database for UI reprocessing.
 */
@Service
@Slf4j
public class TranslationDlqListener {

    @RabbitListener(queues = RabbitMQConfig.DLQ)
    public void processFailedTranslation(TranslationMessage failedMessage,
                                         @Header(name = "x-death", required = false) List<Map<String, ?>> xDeath) {
        
        String reason = "Unknown reason";
        if (xDeath != null && !xDeath.isEmpty()) {
            reason = (String) xDeath.get(0).get("reason");
        }

        if (failedMessage.getTraceId() != null) {
            org.slf4j.MDC.put("traceId", failedMessage.getTraceId());
        }
        
        try {
            log.error("[CRITICAL] Translation job dead-lettered! " +
                    "Translation ID: {}, Source: {}, Target: {}, Reason: {}",
                    failedMessage.getTranslationId(),
                    failedMessage.getSourceLanguageCode(),
                    failedMessage.getTargetLanguageCode(),
                    reason);
        } finally {
            if (failedMessage.getTraceId() != null) {
                org.slf4j.MDC.remove("traceId");
            }
        }
    }
}
