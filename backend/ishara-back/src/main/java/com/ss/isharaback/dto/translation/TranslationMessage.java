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

    /** Current job-contract version. Bump when the kwargs shape changes; the worker keys off it. */
    public static final int CURRENT_SCHEMA_VERSION = 2;

    @Builder.Default
    private int schemaVersion = CURRENT_SCHEMA_VERSION;

    private String traceId;

    private Long translationId;
    private String videoObjectKey;
    private String sourceLanguageCode;
    private String targetLanguageCode;
}
