package com.ss.isharaback.model.enums;

/**
 * Lifecycle of a meeting {@link com.ss.isharaback.model.Summary} job.
 *
 * <ul>
 *   <li>{@code QUEUED} — transcript assembled and published to the summary worker.</li>
 *   <li>{@code PROCESSING} — the worker has started summarizing.</li>
 *   <li>{@code COMPLETED} — summary text is ready.</li>
 *   <li>{@code FAILED} — summarization failed or there was no transcript to summarize.</li>
 * </ul>
 */
public enum SummaryStatus {
    QUEUED,
    PROCESSING,
    COMPLETED,
    FAILED
}
