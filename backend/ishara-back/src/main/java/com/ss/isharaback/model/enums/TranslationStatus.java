package com.ss.isharaback.model.enums;

public enum TranslationStatus {
    /** Row created at upload init; the video has not been confirmed in storage yet. */
    PENDING,
    /** Video confirmed in storage and the job has been enqueued, but no worker has started it. */
    QUEUED,
    /** A worker has begun processing the job. */
    PROCESSING,
    COMPLETED,
    FAILED,
    /** User cancelled the translation; any late worker result is ignored. */
    CANCELLED
}