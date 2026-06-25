package com.ss.isharaback.exception;

import lombok.Getter;

/**
 * Thrown when an action is rate-limited (e.g. the verification-code resend cooldown).
 * Mapped to HTTP 429 with a {@code Retry-After} header by {@code GlobalExceptionHandler}.
 */
@Getter
public class TooManyRequestsException extends RuntimeException {

    private final long retryAfterSeconds;

    public TooManyRequestsException(String message, long retryAfterSeconds) {
        super(message);
        this.retryAfterSeconds = retryAfterSeconds;
    }
}
