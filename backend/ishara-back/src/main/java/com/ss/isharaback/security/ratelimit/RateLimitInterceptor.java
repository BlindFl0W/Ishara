package com.ss.isharaback.security.ratelimit;

import com.ss.isharaback.exception.TooManyRequestsException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.jetbrains.annotations.NotNull;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;

import java.time.Duration;
import java.util.concurrent.TimeUnit;

@Component
@RequiredArgsConstructor
@Slf4j
public class RateLimitInterceptor implements HandlerInterceptor {

    private final StringRedisTemplate stringRedisTemplate;

    @Value("${app.rate-limit.enabled:true}")
    private boolean rateLimitEnabled;

    @Override
    public boolean preHandle(@NotNull HttpServletRequest request, @NotNull HttpServletResponse response, @NotNull Object handler) {
        if (!rateLimitEnabled) {
            return true;
        }

        if (!(handler instanceof HandlerMethod hm)) {
            return true;
        }

        RateLimit rl = hm.getMethodAnnotation(RateLimit.class);
        if (rl == null) {
            return true;
        }

        try {
            String bucket = StringUtils.hasText(rl.bucket()) ? rl.bucket() : hm.getMethod().getName();
            String key = "rl:" + bucket + ":" + getClientIp(request);

            Long count = stringRedisTemplate.opsForValue().increment(key);
            if (count != null) {
                Long ttl = stringRedisTemplate.getExpire(key, TimeUnit.SECONDS);
                // (Re)arm the window on the first hit, or whenever the counter is left without a
                // TTL (getExpire returns -1) — e.g. a previous EXPIRE was missed. Without this a
                // stale, TTL-less counter would only ever grow and could 429 an IP forever.
                if (count == 1L || ttl == null || ttl < 0) {
                    stringRedisTemplate.expire(key, Duration.ofSeconds(rl.windowSeconds()));
                    ttl = (long) rl.windowSeconds();
                }

                if (count > rl.limit()) {
                    throw new TooManyRequestsException("Too many requests. Please slow down.", ttl.intValue());
                }
            }
        } catch (TooManyRequestsException ex) {
            throw ex;
        } catch (Exception ex) {
            log.warn("Redis error during rate limiting, allowing request: {}", ex.getMessage());
        }

        return true;
    }

    /**
     * Resolves the client IP used as the rate-limit bucket key.
     *
     * <p>Trust boundary: this takes the first {@code X-Forwarded-For} hop, which a client can
     * spoof if it can reach the app directly. This is only safe because {@code /api/**} is served
     * exclusively behind the Nginx reverse proxy, which must <em>overwrite</em> (not append)
     * {@code X-Forwarded-For} with the real client IP. Do not expose the app port directly.
     */
    private String getClientIp(HttpServletRequest request) {
        String xfHeader = request.getHeader("X-Forwarded-For");
        if (xfHeader == null || xfHeader.isEmpty()) {
            return request.getRemoteAddr();
        }
        return xfHeader.split(",")[0].trim();
    }
}
