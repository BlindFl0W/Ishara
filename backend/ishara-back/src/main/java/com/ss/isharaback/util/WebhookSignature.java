package com.ss.isharaback.util;

import lombok.extern.slf4j.Slf4j;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;

/**
 * Verifies HMAC-signed internal webhooks (e.g. the AI worker's result callback).
 *
 * <p>The sender signs {@code "{timestamp}.{rawBody}"} with the shared worker secret and sends the
 * hex digest in {@code X-Signature} plus the unix-seconds {@code X-Timestamp}. Verification
 * recomputes the HMAC over the <b>exact raw body bytes</b> (so it must run before any
 * deserialization), compares in constant time, and rejects stale timestamps to block replay.
 */
@Slf4j
public final class WebhookSignature {

    private static final String HMAC_ALGO = "HmacSHA256";

    private WebhookSignature() {}

    public static boolean isValid(String secret, String timestamp, String rawBody,
                                  String providedSignatureHex, long maxSkewSeconds) {
        if (timestamp == null || providedSignatureHex == null || rawBody == null) {
            return false;
        }
        final long ts;
        try {
            ts = Long.parseLong(timestamp.trim());
        } catch (NumberFormatException e) {
            return false;
        }
        long skew = Math.abs(Instant.now().getEpochSecond() - ts);
        if (skew > maxSkewSeconds) {
            log.warn("Rejecting webhook: timestamp skew {}s exceeds max {}s", skew, maxSkewSeconds);
            return false;
        }

        String expectedHex = hmacSha256Hex(secret, timestamp + "." + rawBody);
        // Constant-time comparison to avoid leaking the signature via timing.
        return MessageDigest.isEqual(
                expectedHex.getBytes(StandardCharsets.UTF_8),
                providedSignatureHex.getBytes(StandardCharsets.UTF_8));
    }

    private static String hmacSha256Hex(String secret, String data) {
        try {
            Mac mac = Mac.getInstance(HMAC_ALGO);
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), HMAC_ALGO));
            byte[] digest = mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (Exception e) {
            throw new IllegalStateException("Failed to compute HMAC signature", e);
        }
    }
}
