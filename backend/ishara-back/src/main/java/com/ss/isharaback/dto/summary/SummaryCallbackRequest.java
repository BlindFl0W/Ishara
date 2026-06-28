package com.ss.isharaback.dto.summary;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Terminal result reported by the summary worker to
 * {@code POST /internal/meetings/{code}/summary} (guarded by {@code X-Worker-Secret}).
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SummaryCallbackRequest {

    /** "COMPLETED" or "FAILED". */
    private String status;

    /** The generated summary text (present when COMPLETED). */
    private String summaryText;

    /** Identifier of the model that produced the summary, e.g. "Qwen2.5-1.5B" or "mock". */
    private String aiModelUsed;

    /** Failure detail (present when FAILED). */
    private String errorMessage;
}
