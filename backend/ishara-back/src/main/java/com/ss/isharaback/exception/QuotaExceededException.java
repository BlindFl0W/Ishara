package com.ss.isharaback.exception;

/**
 * Thrown when a user exceeds an upload quota or rate limit. Mapped to HTTP 429 by
 * {@link GlobalExceptionHandler}.
 */
public class QuotaExceededException extends RuntimeException {
    public QuotaExceededException(String message) {
        super(message);
    }
}
