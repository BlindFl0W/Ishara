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
public class EmailVerificationService {

    private final StringRedisTemplate redisTemplate;
    private final PasswordEncoder passwordEncoder;
    private final EmailService emailService;
    private final UserRepository userRepository;

    @Value("${app.verification.code-ttl-minutes:10}")
    private int codeTtlMinutes;

    /**
     * -- GETTER --
     * Configured resend-cooldown window (seconds) — used for anti-enumeration responses.
     */
    @Getter
    @Value("${app.verification.resend-cooldown-seconds:60}")
    private int resendCooldownSeconds;

    @Value("${app.verification.max-attempts:5}")
    private int maxAttempts;

    private static final String OTP_PREFIX = "otp:";
    private static final String COOLDOWN_PREFIX = "otp:cd:";
    private static final String HASH_KEY = "codeHash";
    private static final String ATTEMPTS_KEY = "attempts";

    private final SecureRandom random = new SecureRandom();

    public int sendCodeFor(User user) {
        String email = user.getEmail();
        String cooldownKey = COOLDOWN_PREFIX + email;

        // Cooldown check — surface the remaining TTL so the API can return 429 + Retry-After
        Long remaining = redisTemplate.getExpire(cooldownKey, TimeUnit.SECONDS);
        if (remaining != null && remaining > 0) {
            throw new TooManyRequestsException("Please wait before requesting a new code", remaining);
        }

        // Generate 6-digit code
        int codeInt = 100000 + random.nextInt(900000);
        String code = String.valueOf(codeInt);

        log.info("Generated verification code for {}", email);

        String otpKey = OTP_PREFIX + email;
        String encodedCode = passwordEncoder.encode(code);

        // Store hash and attempts
        redisTemplate.opsForHash().putAll(otpKey, Map.of(
                HASH_KEY, encodedCode,
                ATTEMPTS_KEY, "0"
        ));
        redisTemplate.expire(otpKey, Duration.ofMinutes(codeTtlMinutes));

        // try {
        //     // Send email before setting cooldown
        //     emailService.sendVerificationCode(email, code);
        // } catch (org.springframework.mail.MailException ex) {
        //     // Clean up the OTP key on send failure
        //     redisTemplate.delete(otpKey);
        //     log.error("Failed to send verification email to {}: {}", email, ex.getMessage());
        //     throw new BadRequestException("Couldn't send verification email, please try again");
        // }
        // Skip email sending and print the code in the logs instead
        log.info("VERIFICATION CODE FOR {}: {}", email, code);

        // Set cooldown key after email has been successfully sent
        redisTemplate.opsForValue().set(cooldownKey, "1", Duration.ofSeconds(resendCooldownSeconds));
        return resendCooldownSeconds;
    }

    public void verifyCode(User user, String code) {
        if (user.isEmailVerified()) {
            log.info("User {} is already verified, verification call is idempotent.", user.getEmail());
            return;
        }

        String email = user.getEmail();
        String otpKey = OTP_PREFIX + email;

        // Read from Redis
        List<Object> hashValues = redisTemplate.opsForHash().multiGet(otpKey, List.of(HASH_KEY, ATTEMPTS_KEY));
        if (hashValues.get(0) == null) {
            throw new BadRequestException("Verification code has expired or is invalid");
        }

        String codeHash = (String) hashValues.get(0);
        int attempts = Integer.parseInt((String) hashValues.get(1));

        if (attempts >= maxAttempts) {
            throw new BadRequestException("Too many verification attempts. Please request a new code");
        }

        if (!passwordEncoder.matches(code, codeHash)) {
            redisTemplate.opsForHash().increment(otpKey, ATTEMPTS_KEY, 1);
            throw new BadRequestException("Invalid verification code");
        }

        // Mark as verified
        user.setEmailVerified(true);
        userRepository.save(user);

        // Delete Redis OTP key
        redisTemplate.delete(otpKey);
        log.info("User {} successfully verified their email.", email);
    }
}
