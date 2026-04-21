package com.ss.isharaback.dto.translation;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;

/**
 * Message sent over RabbitMQ to request asynchronous video translation.
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class TranslationMessage implements Serializable {
    private Long translationId;
    private String videoObjectKey;
    private String sourceLanguageCode;
    private String targetLanguageCode;
}
