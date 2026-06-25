package com.ss.isharaback.service.email;

import com.ss.isharaback.exception.BadRequestException;
import com.ss.isharaback.exception.TooManyRequestsException;
import com.ss.isharaback.model.User;
import com.ss.isharaback.repository.UserRepository;
import lombok.Getter;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

@Service
@RequiredArgsConstructor
@Slf4j
@Transactional
public class PasswordResetService {

    private final StringRedisTemplate redisTemplate;
    private final PasswordEncoder passwordEncoder;
    private final EmailService emailService;
    private final UserRepository userRepository;

    @Value("${app.password-reset.code-ttl-minutes:15}")
    private int codeTtlMinutes;

    @Getter
    @Value("${app.password-reset.resend-cooldown-seconds:60}")
    private int resendCooldownSeconds;

    @Value("${app.password-reset.max-attempts:5}")
    private int maxAttempts;

    @Value("${jwt.refresh-expiration}")
    private long refreshExpirationMs;

    private static final String OTP_PREFIX = "pwdreset:";
    private static final String COOLDOWN_PREFIX = "pwdreset:cd:";
    private static final String PWD_CHANGED_PREFIX = "pwdChangedAt:";
    private static final String HASH_KEY = "codeHash";
    private static final String ATTEMPTS_KEY = "attempts";

    private final SecureRandom random = new SecureRandom();

    public int sendResetCodeFor(User user) {
        String email = user.getEmail();
        String cooldownKey = COOLDOWN_PREFIX + email;

        Long remaining = redisTemplate.getExpire(cooldownKey, TimeUnit.SECONDS);
        if (remaining != null && remaining > 0) {
            throw new TooManyRequestsException("Please wait before requesting a new password reset code", remaining.intValue());
        }

        int codeInt = 100000 + random.nextInt(900000);
        String code = String.valueOf(codeInt);

        log.info("Generated password reset code for {}", email);

        String otpKey = OTP_PREFIX + email;
        String encodedCode = passwordEncoder.encode(code);

        redisTemplate.opsForHash().putAll(otpKey, Map.of(
                HASH_KEY, encodedCode,
                ATTEMPTS_KEY, "0"
        ));
        redisTemplate.expire(otpKey, Duration.ofMinutes(codeTtlMinutes));

        try {
            emailService.sendPasswordResetCode(email, code);
        } catch (org.springframework.mail.MailException ex) {
            redisTemplate.delete(otpKey);
            log.error("Failed to send password reset email to {}: {}", email, ex.getMessage());
            throw new BadRequestException("Couldn't send password reset email, please try again");
        }

        redisTemplate.opsForValue().set(cooldownKey, "1", Duration.ofSeconds(resendCooldownSeconds));
        return resendCooldownSeconds;
    }

    public void resetPassword(User user, String code, String newPassword) {
        String email = user.getEmail();
        String otpKey = OTP_PREFIX + email;

        List<Object> hashValues = redisTemplate.opsForHash().multiGet(otpKey, List.of(HASH_KEY, ATTEMPTS_KEY));
        if (hashValues == null || hashValues.get(0) == null) {
            throw new BadRequestException("Password reset code has expired or is invalid");
        }

        String codeHash = (String) hashValues.get(0);
        int attempts = Integer.parseInt((String) hashValues.get(1));

        if (attempts >= maxAttempts) {
            throw new BadRequestException("Too many verification attempts. Please request a new password reset code");
        }

        if (!passwordEncoder.matches(code, codeHash)) {
            redisTemplate.opsForHash().increment(otpKey, ATTEMPTS_KEY, 1);
            throw new BadRequestException("Invalid password reset code");
        }

        user.setPasswordHash(passwordEncoder.encode(newPassword));
        user.setEmailVerified(true);
        userRepository.save(user);

        // Invalidate every access/refresh token issued before now: stamp the change time so
        // JwtAuthenticationFilter / refreshToken reject tokens with an earlier iat. TTL = refresh
        // lifetime, after which no pre-reset token can still be valid. Stamped before consuming the
        // OTP so a Redis failure rolls back the password change (the OTP stays usable for a retry).
        redisTemplate.opsForValue().set(
                PWD_CHANGED_PREFIX + email,
                String.valueOf(System.currentTimeMillis()),
                Duration.ofMillis(refreshExpirationMs));

        redisTemplate.delete(otpKey);
        log.info("User {} successfully reset their password.", email);
    }
}
