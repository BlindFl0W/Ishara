package com.ss.isharaback.dto.summary;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.util.List;

/**
 * Job message sent over RabbitMQ to request a meeting summary. Carries the whole assembled
 * transcript (captions + sign + chat) so the worker needs no database access.
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class SummaryMessage implements Serializable {

    /** Job-contract version; bump when the shape changes. The worker keys off it. */
    public static final int CURRENT_SCHEMA_VERSION = 1;

    @Builder.Default
    private int schemaVersion = CURRENT_SCHEMA_VERSION;

    private Long summaryId;
    private String meetingCode;

    /** Target output language: "AR" or "EN". */
    private String targetLanguage;

    private List<SummarySegment> segments;
}
