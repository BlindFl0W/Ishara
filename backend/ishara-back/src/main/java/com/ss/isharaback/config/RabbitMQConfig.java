package com.ss.isharaback.config;

import org.springframework.amqp.core.*;
import org.springframework.amqp.rabbit.config.SimpleRabbitListenerContainerFactory;
import org.springframework.amqp.rabbit.connection.ConnectionFactory;
import org.springframework.amqp.support.converter.JacksonJsonMessageConverter;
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
        return new JacksonJsonMessageConverter();
    }

    @Bean
    public SimpleRabbitListenerContainerFactory rabbitListenerContainerFactory(
            ConnectionFactory connectionFactory,
            MessageConverter jackson2JsonMessageConverter) {
        SimpleRabbitListenerContainerFactory factory = new SimpleRabbitListenerContainerFactory();
        factory.setConnectionFactory(connectionFactory);
        factory.setMessageConverter(jackson2JsonMessageConverter);
        return factory;
    }
}
