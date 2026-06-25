package com.ss.isharaback.service.translation;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Simple in-memory per-user rate limiter for upload initiation: a token bucket that fully refills
 * once per window. Adequate for a single backend instance (dev/demo); a distributed deployment
 * should back this with Redis so the limit is shared across instances.
 */
@Component
public class UploadRateLimiter {

    @Value("${translation.rate-limit.capacity:5}")
    private int capacity;

    @Value("${translation.rate-limit.refill-period-seconds:60}")
    private long refillPeriodSeconds;

    private final Map<Long, Bucket> buckets = new ConcurrentHashMap<>();

    /** Consumes a token for the user; returns false when the per-window limit is exhausted. */
    public boolean tryAcquire(Long userId) {
        Bucket bucket = buckets.computeIfAbsent(userId, k -> new Bucket(capacity, Instant.now()));
        synchronized (bucket) {
            if (Duration.between(bucket.lastRefill, Instant.now()).getSeconds() >= refillPeriodSeconds) {
                bucket.tokens = capacity;
                bucket.lastRefill = Instant.now();
            }
            if (bucket.tokens >= 1) {
                bucket.tokens--;
                return true;
            }
            return false;
        }
    }

    private static final class Bucket {
        int tokens;
        Instant lastRefill;

        Bucket(int tokens, Instant lastRefill) {
            this.tokens = tokens;
            this.lastRefill = lastRefill;
        }
    }
}
