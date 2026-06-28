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

    // ── Meeting summarization topology (mirrors the translation queue) ──────────────────────────
    public static final String SUMMARY_EXCHANGE = "summary.exchange";
    public static final String SUMMARY_QUEUE = "summary.queue";
    public static final String SUMMARY_ROUTING_KEY = "summary.process";
    public static final String SUMMARY_DLX = "summary.dlx";
    public static final String SUMMARY_DLQ = "summary.dlq";
    public static final String SUMMARY_DLQ_ROUTING_KEY = "summary.dead";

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

    // ── Summary beans ───────────────────────────────────────────────────────────────────────────

    @Bean
    public DirectExchange summaryExchange() {
        return new DirectExchange(SUMMARY_EXCHANGE);
    }

    /**
     * Summary work queue with a dead-letter exchange for rejected jobs. As with the translation
     * queue, the args are immutable — recreate the queue (`docker compose down -v`) if it already
     * exists without them. The summary worker (ai/summary-agent) declares the same args.
     */
    @Bean
    public Queue summaryQueue() {
        return QueueBuilder.durable(SUMMARY_QUEUE)
                .withArgument("x-dead-letter-exchange", SUMMARY_DLX)
                .withArgument("x-dead-letter-routing-key", SUMMARY_DLQ_ROUTING_KEY)
                .build();
    }

    @Bean
    public Binding summaryBinding(Queue summaryQueue, DirectExchange summaryExchange) {
        return BindingBuilder.bind(summaryQueue).to(summaryExchange).with(SUMMARY_ROUTING_KEY);
    }

    @Bean
    public DirectExchange summaryDlx() {
        return new DirectExchange(SUMMARY_DLX);
    }

    @Bean
    public Queue summaryDlq() {
        return QueueBuilder.durable(SUMMARY_DLQ).build();
    }

    @Bean
    public Binding summaryDlqBinding(Queue summaryDlq, DirectExchange summaryDlx) {
        return BindingBuilder.bind(summaryDlq).to(summaryDlx).with(SUMMARY_DLQ_ROUTING_KEY);
    }

    @Bean
    public MessageConverter jackson2JsonMessageConverter() {
        return new JacksonJsonMessageConverter();
    }
}

