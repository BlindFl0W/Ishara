package com.ss.isharaback.config;

import org.springframework.amqp.core.*;
import org.springframework.amqp.rabbit.connection.ConnectionFactory;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.amqp.support.converter.Jackson2JsonMessageConverter;
import org.springframework.amqp.support.converter.MessageConverter;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class RabbitMQConfig {

    public static final String EXCHANGE = "translation.exchange";
    public static final String QUEUE = "translation.queue";
    public static final String ROUTING_KEY = "translation.process";

    @Bean
    public DirectExchange translationExchange() {
        return new DirectExchange(EXCHANGE);
    }

    @Bean
    public Queue translationQueue() {
        return QueueBuilder.durable(QUEUE).build();
    }

    @Bean
    public Binding translationBinding(Queue translationQueue, DirectExchange translationExchange) {
        return BindingBuilder
                .bind(translationQueue)
                .to(translationExchange)
                .with(ROUTING_KEY);
    }

    @Bean
    public MessageConverter jackson2JsonMessageConverter() {
        return new Jackson2JsonMessageConverter();
    }

    @Bean
    public RabbitTemplate rabbitTemplate(ConnectionFactory connectionFactory,
                                         MessageConverter messageConverter) {
        RabbitTemplate template = new RabbitTemplate(connectionFactory);
        template.setMessageConverter(messageConverter);
        return template;
    }
}
