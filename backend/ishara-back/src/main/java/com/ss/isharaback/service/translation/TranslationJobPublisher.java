package com.ss.isharaback.service.translation;

import com.ss.isharaback.dto.translation.TranslationMessage;
import com.ss.isharaback.model.VideoTranslation;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * Builds the RabbitMQ job message and registers a post-commit hook that dispatches it via
 * {@link TranslationProducer}. Keeping the publish after-commit ensures a worker can never
 * receive a job for a database row that is not yet visible.
 * <p>
 * The message is built eagerly (inside the active transaction) so that lazy language
 * associations are resolved before the post-commit callback fires.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class TranslationJobPublisher {

    private final TranslationProducer translationProducer;

    /**
     * Registers a {@link TransactionSynchronization} that publishes the translation job
     * to RabbitMQ immediately after the surrounding transaction commits.
     *
     * @param translation the persisted (saved) translation row — must be called inside a transaction
     */
    public void enqueueAfterCommit(VideoTranslation translation) {
        String traceId = java.util.UUID.randomUUID().toString();
        
        TranslationMessage message = TranslationMessage.builder()
                .traceId(traceId)
                .translationId(translation.getId())
                .videoObjectKey(translation.getVideoPath())
                .sourceLanguageCode(translation.getSourceSignLanguage().getCode())
                .targetLanguageCode(translation.getTargetOutputLanguage().getCode())
                .build();

        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                org.slf4j.MDC.put("traceId", traceId);
                try {
                    translationProducer.sendTranslationRequest(message);
                    log.info("Enqueued translation job after commit: id={}", message.getTranslationId());
                } finally {
                    org.slf4j.MDC.remove("traceId");
                }
            }
        });
    }
}
