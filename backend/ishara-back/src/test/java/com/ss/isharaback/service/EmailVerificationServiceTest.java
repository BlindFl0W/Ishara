package com.ss.isharaback.service;

import com.ss.isharaback.exception.BadRequestException;
import com.ss.isharaback.exception.TooManyRequestsException;
import com.ss.isharaback.model.User;
import com.ss.isharaback.repository.UserRepository;
import com.ss.isharaback.service.email.EmailService;
import com.ss.isharaback.service.email.EmailVerificationService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.redis.core.HashOperations;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
public class EmailVerificationServiceTest {

    @Mock
    private StringRedisTemplate redisTemplate;

    @Mock
    private HashOperations<String, Object, Object> hashOperations;

    @Mock
    private ValueOperations<String, String> valueOperations;

    @Mock
    private PasswordEncoder passwordEncoder;

    @Mock
    private EmailService emailService;

    @Mock
    private UserRepository userRepository;

    @InjectMocks
    private EmailVerificationService emailVerificationService;

    private User testUser;

    @BeforeEach
    public void setUp() {
        testUser = User.builder()
                .id(1L)
                .email("test@example.com")
                .name("testuser")
                .emailVerified(false)
                .build();

        ReflectionTestUtils.setField(emailVerificationService, "codeTtlMinutes", 10);
        ReflectionTestUtils.setField(emailVerificationService, "resendCooldownSeconds", 60);
        ReflectionTestUtils.setField(emailVerificationService, "maxAttempts", 5);
    }

    @Test
    @SuppressWarnings("unchecked")
    public void testSendCodeFor_Success() {
        when(redisTemplate.getExpire(anyString(), eq(TimeUnit.SECONDS))).thenReturn(-2L);
        when(redisTemplate.opsForHash()).thenReturn(hashOperations);
        when(redisTemplate.opsForValue()).thenReturn(valueOperations);
        when(passwordEncoder.encode(anyString())).thenReturn("hashed_code");

        int resendInSeconds = emailVerificationService.sendCodeFor(testUser);

        assertEquals(60, resendInSeconds);
        verify(hashOperations).putAll(eq("otp:test@example.com"), any(Map.class));
        verify(redisTemplate).expire(eq("otp:test@example.com"), eq(Duration.ofMinutes(10)));
        verify(valueOperations).set(eq("otp:cd:test@example.com"), eq("1"), eq(Duration.ofSeconds(60)));
        verify(emailService).sendVerificationCode(eq("test@example.com"), anyString());
    }

    @Test
    public void testSendCodeFor_CooldownThrows() {
        when(redisTemplate.getExpire("otp:cd:test@example.com", TimeUnit.SECONDS)).thenReturn(45L);

        TooManyRequestsException ex = assertThrows(TooManyRequestsException.class,
                () -> emailVerificationService.sendCodeFor(testUser));
        assertEquals(45L, ex.getRetryAfterSeconds());
        verifyNoInteractions(emailService);
    }

    @Test
    public void testVerifyCode_Success() {
        when(redisTemplate.opsForHash()).thenReturn(hashOperations);
        when(hashOperations.multiGet("otp:test@example.com", List.of("codeHash", "attempts")))
                .thenReturn(List.of("hashed_code", "0"));
        when(passwordEncoder.matches("123456", "hashed_code")).thenReturn(true);

        emailVerificationService.verifyCode(testUser, "123456");

        assertTrue(testUser.isEmailVerified());
        verify(userRepository).save(testUser);
        verify(redisTemplate).delete("otp:test@example.com");
    }

    @Test
    public void testVerifyCode_ExpiredCodeThrows() {
        when(redisTemplate.opsForHash()).thenReturn(hashOperations);
        when(hashOperations.multiGet("otp:test@example.com", List.of("codeHash", "attempts")))
                .thenReturn(java.util.Arrays.asList(null, null)); // Not found in Redis

        assertThrows(BadRequestException.class, () -> emailVerificationService.verifyCode(testUser, "123456"));
        assertFalse(testUser.isEmailVerified());
        verifyNoInteractions(userRepository);
    }

    @Test
    public void testVerifyCode_TooManyAttemptsThrows() {
        when(redisTemplate.opsForHash()).thenReturn(hashOperations);
        when(hashOperations.multiGet("otp:test@example.com", List.of("codeHash", "attempts")))
                .thenReturn(List.of("hashed_code", "5")); // Max attempts met

        assertThrows(BadRequestException.class, () -> emailVerificationService.verifyCode(testUser, "123456"));
        assertFalse(testUser.isEmailVerified());
        verifyNoInteractions(userRepository);
    }

    @Test
    public void testVerifyCode_IncorrectCodeIncrementsAttempts() {
        when(redisTemplate.opsForHash()).thenReturn(hashOperations);
        when(hashOperations.multiGet("otp:test@example.com", List.of("codeHash", "attempts")))
                .thenReturn(List.of("hashed_code", "2"));
        when(passwordEncoder.matches("wrongcode", "hashed_code")).thenReturn(false);

        assertThrows(BadRequestException.class, () -> emailVerificationService.verifyCode(testUser, "wrongcode"));

        assertFalse(testUser.isEmailVerified());
        verify(hashOperations).increment("otp:test@example.com", "attempts", 1);
        verifyNoInteractions(userRepository);
    }

    @Test
    public void testVerifyCode_AlreadyVerifiedIsIdempotent() {
        testUser.setEmailVerified(true);

        emailVerificationService.verifyCode(testUser, "123456");

        verifyNoInteractions(redisTemplate);
        verifyNoInteractions(userRepository);
    }

    @Test
    public void testSendCodeFor_MailExceptionCleansUpAndThrows() {
        when(redisTemplate.getExpire(anyString(), eq(TimeUnit.SECONDS))).thenReturn(-2L);
        when(redisTemplate.opsForHash()).thenReturn(hashOperations);
        when(passwordEncoder.encode(anyString())).thenReturn("hashed_code");
        doThrow(new org.springframework.mail.MailSendException("SMTP error"))
                .when(emailService).sendVerificationCode(eq("test@example.com"), anyString());

        BadRequestException exception = assertThrows(BadRequestException.class, () ->
                emailVerificationService.sendCodeFor(testUser)
        );
        assertEquals("Couldn't send verification email, please try again", exception.getMessage());

        verify(redisTemplate).delete("otp:test@example.com");
        verifyNoInteractions(valueOperations);
    }
}
