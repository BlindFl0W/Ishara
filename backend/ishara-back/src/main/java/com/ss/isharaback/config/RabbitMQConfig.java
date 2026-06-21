package com.ss.isharaback.config;

import org.springframework.amqp.core.*;
import org.springframework.amqp.support.converter.JacksonJsonMessageConverter;
import org.springframework.amqp.support.converter.MessageConverter;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;


@Configuration
public class RabbitMQConfig {

    public static final String EXCHANGE = "translation.exchange";
    public static final String QUEUE = "translation.queue";
    public static final String ROUTING_KEY = "translation.process";

    // Dead-letter topology: messages rejected by the worker (poison / un-processable) are routed
    // here for inspection instead of being dropped or redelivered forever.
    public static final String DLX = "translation.dlx";
    public static final String DLQ = "translation.dlq";
    public static final String DLQ_ROUTING_KEY = "translation.dead";

    @Bean
    public DirectExchange translationExchange() {
        return new DirectExchange(EXCHANGE);
    }

    /**
     * Main work queue. Declared with a dead-letter exchange so rejected messages dead-letter.
     * NOTE: queue arguments are immutable — if {@code translation.queue} already exists from an
     * earlier run without these args, recreate it (`docker compose down -v`) or RabbitMQ will throw
     * PRECONDITION_FAILED. The worker (ai/production/celery_app.py) declares the same args.
     */
    @Bean
    public Queue translationQueue() {
        return QueueBuilder.durable(QUEUE)
                .withArgument("x-dead-letter-exchange", DLX)
                .withArgument("x-dead-letter-routing-key", DLQ_ROUTING_KEY)
                .build();
    }

    @Bean
    public Binding translationBinding(Queue translationQueue, DirectExchange translationExchange) {
        return BindingBuilder
                .bind(translationQueue)
                .to(translationExchange)
                .with(ROUTING_KEY);
    }

    @Bean
    public DirectExchange translationDlx() {
        return new DirectExchange(DLX);
    }

    @Bean
    public Queue translationDlq() {
        return QueueBuilder.durable(DLQ).build();
    }

    @Bean
    public Binding translationDlqBinding(Queue translationDlq, DirectExchange translationDlx) {
        return BindingBuilder
                .bind(translationDlq)
                .to(translationDlx)
                .with(DLQ_ROUTING_KEY);
    }

    // Storage-event topology: MinIO publishes s3:ObjectCreated events to this exchange (configured
    // via MINIO_NOTIFY_AMQP_* in docker-compose); the backend consumes them to reconcile uploads
    // that were PUT to storage but never committed by the client (abandoned commit).
    public static final String STORAGE_EVENTS_EXCHANGE = "minio.events";
    public static final String STORAGE_EVENTS_QUEUE = "storage.events.queue";
    public static final String STORAGE_EVENTS_ROUTING_KEY = "storage.objectcreated";

    @Bean
    public DirectExchange storageEventsExchange() {
        return new DirectExchange(STORAGE_EVENTS_EXCHANGE, true, false);
    }

    @Bean
    public Queue storageEventsQueue() {
        return QueueBuilder.durable(STORAGE_EVENTS_QUEUE).build();
    }

    @Bean
    public Binding storageEventsBinding(Queue storageEventsQueue, DirectExchange storageEventsExchange) {
        return BindingBuilder
                .bind(storageEventsQueue)
                .to(storageEventsExchange)
                .with(STORAGE_EVENTS_ROUTING_KEY);
    }

    @Bean
    public MessageConverter jackson2JsonMessageConverter() {
        return new JacksonJsonMessageConverter();
    }
}

