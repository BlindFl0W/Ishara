package com.ss.isharaback.service;

import com.ss.isharaback.dto.auth.*;
import com.ss.isharaback.dto.user.UserRegistrationRequest;
import com.ss.isharaback.dto.user.UserResponse;
import com.ss.isharaback.exception.*;
import com.ss.isharaback.mapper.UserMapper;
import com.ss.isharaback.model.User;
import com.ss.isharaback.repository.UserRepository;
import com.ss.isharaback.security.GoogleTokenVerifier;
import com.ss.isharaback.security.JwtTokenProvider;
import com.google.api.client.googleapis.auth.oauth2.GoogleIdToken;
import com.ss.isharaback.service.email.EmailVerificationService;
import com.ss.isharaback.service.email.PasswordResetService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.jetbrains.annotations.Nullable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.util.StringUtils;

import java.time.Duration;
import java.util.Date;
import java.util.Optional;
import java.util.concurrent.TimeUnit;

@Service
@RequiredArgsConstructor
@Slf4j
@Transactional
public class AuthService {

    private final AuthenticationManager authenticationManager;
    private final JwtTokenProvider jwtTokenProvider;
    private final UserService userService;
    private final UserMapper userMapper;
    private final UserDetailsService userDetailsService;
    private final GoogleTokenVerifier googleTokenVerifier;
    private final EmailVerificationService emailVerificationService;
    private final StringRedisTemplate stringRedisTemplate;
    private final UserRepository userRepository;
    private final PasswordResetService passwordResetService;
    private final MinioStorageService minioStorageService;

    @Value("${jwt.expiration}")
    private Long jwtExpiration;

    @Value("${app.login-lockout.max-attempts:5}")
    private int maxAttempts;

    @Value("${app.login-lockout.window-seconds:900}")
    private int windowSeconds;

    @Value("${app.login-lockout.lockout-seconds:900}")
    private int lockoutSeconds;

    /**
     * Authenticate user and generate JWT tokens
     */
    public LoginResponse login(LoginRequest request) {
        log.info("Login attempt for email: {}", request.getEmail());
        String email = request.getEmail();
        String lockKey = "login:lock:" + email;
        String failKey = "login:fail:" + email;

        try {
            Long lockTtl = stringRedisTemplate.getExpire(lockKey, TimeUnit.SECONDS);
            if (lockTtl != null && lockTtl > 0) {
                log.warn("Account locked for email: {}", email);
                throw new TooManyRequestsException("Account temporarily locked", lockTtl.intValue());
            }
        } catch (TooManyRequestsException e) {
            throw e;
        } catch (Exception e) {
            log.warn("Redis error during lockout check: {}", e.getMessage());
        }

        try {
            // Authenticate user
            Authentication authentication = authenticationManager.authenticate(
                    new UsernamePasswordAuthenticationToken(
                            email,
                            request.getPassword()
                    )
            );

            // Set authentication in security context
            SecurityContextHolder.getContext().setAuthentication(authentication);

            // Load user and verify gate before generating tokens
            User user = userService.findByEmail(request.getEmail());
            if (!user.isEmailVerified()) {
                log.warn("Login failed: email {} not verified", request.getEmail());
                throw new EmailNotVerifiedException("Please verify your email before logging in.");
            }

            // Generate tokens
            String accessToken = jwtTokenProvider.generateToken(authentication);
            String refreshToken = jwtTokenProvider.generateRefreshToken(authentication.getName());

            String avatarUrl = getAvatarUrl(user.getImagePath());

            // Get user details
            UserResponse userResponse = userMapper.toResponse(user, avatarUrl);

            // Clear failure counter on success
            try {
                stringRedisTemplate.delete(failKey);
            } catch (Exception e) {
                log.warn("Redis error during clearing failure counter: {}", e.getMessage());
            }

            return LoginResponse.builder()
                    .accessToken(accessToken)
                    .refreshToken(refreshToken)
                    .tokenType("Bearer")
                    .expiresIn(jwtExpiration / 1000) // Convert milliseconds to seconds
                    .user(userResponse)
                    .build();

        } catch (BadCredentialsException ex) {
            log.error("Invalid credentials for email: {}", email);
            try {
                Long count = stringRedisTemplate.opsForValue().increment(failKey);
                if (count != null) {
                    // (Re)arm the counting window on the first failure, or if the counter was
                    // left without a TTL (getExpire returns -1) — guards against a missed EXPIRE.
                    Long ttl = stringRedisTemplate.getExpire(failKey, TimeUnit.SECONDS);
                    if (count == 1L || ttl == null || ttl < 0) {
                        stringRedisTemplate.expire(failKey, Duration.ofSeconds(windowSeconds));
                    }
                    if (count >= maxAttempts) {
                        stringRedisTemplate.opsForValue().set(lockKey, "1", Duration.ofSeconds(lockoutSeconds));
                        stringRedisTemplate.delete(failKey);
                        log.warn("Account locked due to too many failed attempts: {}", email);
                    }
                }
            } catch (Exception e) {
                log.warn("Redis error during failed login recording: {}", e.getMessage());
            }
            throw new InvalidCredentialsException("Invalid email or password");
        }
    }

    /**
     * Register new user, trigger OTP generation and email sending, and return registration info
     */
    public RegistrationResponse register(UserRegistrationRequest request) {
        log.info("Registration attempt for email: {}", request.getEmail());

        // Register user (unverified by default)
        User user = userService.register(request);

        // --- Email verification disabled for deployment ---
        // int resendInSeconds = emailVerificationService.sendCodeFor(user);
        // Mark user as verified immediately (skip OTP)
        user.setEmailVerified(true);
        userRepository.save(user);
        log.info("User registered and auto-verified (email step skipped): {}", request.getEmail());

        return RegistrationResponse.builder()
                .email(user.getEmail())
                .verificationRequired(false)
                .resendInSeconds(0)
                .build();
    }

    /**
     * Verify email via 6-digit OTP code and perform auto-login (return tokens)
     */
    public LoginResponse verifyEmail(VerifyEmailRequest request) {
        log.info("Email verification attempt for email: {}", request.getEmail());

        User user = userService.findByEmail(request.getEmail());
        emailVerificationService.verifyCode(user, request.getCode());

        // Auto-login: generate security context and tokens
        UserDetails userDetails = userDetailsService.loadUserByUsername(user.getEmail());
        Authentication authentication = new UsernamePasswordAuthenticationToken(
                userDetails,
                null,
                userDetails.getAuthorities()
        );
        SecurityContextHolder.getContext().setAuthentication(authentication);

        String accessToken = jwtTokenProvider.generateToken(authentication);
        String refreshToken = jwtTokenProvider.generateRefreshToken(user.getEmail());

        log.info("User email verified and logged in successfully: {}", request.getEmail());

        String avatarUrl = getAvatarUrl(user.getImagePath());

        return LoginResponse.builder()
                .accessToken(accessToken)
                .refreshToken(refreshToken)
                .tokenType("Bearer")
                .expiresIn(jwtExpiration / 1000)
                .user(userMapper.toResponse(user, avatarUrl))
                .build();
    }

    /**
     * Resends email verification code (respects cooldown, anti-enumeration)
     */
    public ResendVerificationResponse resendVerification(ResendVerificationRequest request) {
        log.info("Resend verification code attempt for email: {}", request.getEmail());

        int resendInSeconds = emailVerificationService.getResendCooldownSeconds();
        Optional<User> userOpt = userService.findOptionalByEmail(request.getEmail());
        if (userOpt.isEmpty()) {
            // Unknown email — respond as if sent (anti-enumeration)
            log.info("Resend ignored (anti-enumeration): no account for {}", request.getEmail());
        } else if (!userOpt.get().isEmailVerified()) {
            // Propagates TooManyRequestsException → 429 + Retry-After while cooling down
            resendInSeconds = emailVerificationService.sendCodeFor(userOpt.get());
            log.info("Resent verification code successfully to: {}", request.getEmail());
        } else {
            log.info("Resend ignored: user {} is already verified", request.getEmail());
        }

        return ResendVerificationResponse.builder()
                .resendInSeconds(resendInSeconds)
                .build();
    }

    /**
     * Initiate forgot password flow
     */
    public ForgotPasswordResponse forgotPassword(ForgotPasswordRequest request) {
        log.info("Forgot password attempt for email: {}", request.getEmail());
        int resendInSeconds = passwordResetService.getResendCooldownSeconds();
        Optional<User> userOpt = userService.findOptionalByEmail(request.getEmail());
        if (userOpt.isPresent()) {
            resendInSeconds = passwordResetService.sendResetCodeFor(userOpt.get());
            log.info("Sent password reset code to: {}", request.getEmail());
        } else {
            log.info("Forgot password ignored (anti-enumeration): no account for {}", request.getEmail());
        }
        return ForgotPasswordResponse.builder()
                .resendInSeconds(resendInSeconds)
                .build();
    }

    /**
     * Reset password via OTP
     */
    public void resetPassword(ResetPasswordRequest request) {
        log.info("Reset password attempt for email: {}", request.getEmail());
        User user = userService.findOptionalByEmail(request.getEmail()).orElse(null);
        if (user == null) {
            // Anti-enumeration: an unknown email must look identical to a wrong/expired code,
            // matching the generic response from PasswordResetService.resetPassword.
            log.info("Reset password ignored (anti-enumeration): no account for {}", request.getEmail());
            throw new BadRequestException("Password reset code has expired or is invalid");
        }
        passwordResetService.resetPassword(user, request.getCode(), request.getNewPassword());
        log.info("Password successfully reset for email: {}", request.getEmail());
    }

    /**
     * Refresh access token using refresh token
     */
    public LoginResponse refreshToken(RefreshTokenRequest request) {
        log.info("Token refresh attempt");

        String refreshToken = request.getRefreshToken();

        // Validate refresh token structure and expiration
        if (!jwtTokenProvider.validateToken(refreshToken)) {
            log.error("Invalid refresh token structure or expired");
            throw new UnauthorizedException("Invalid or expired refresh token");
        }

        // Extract jti and check if revoked
        String jti = jwtTokenProvider.extractJti(refreshToken);
        if (jti != null && Boolean.TRUE.equals(stringRedisTemplate.hasKey("revoked:jti:" + jti))) {
            log.error("Attempt to use a revoked refresh token");
            throw new UnauthorizedException("Invalid or expired refresh token");
        }

        // Extract email from refresh token (stored as name in JWT)
        String email = jwtTokenProvider.extractUsername(refreshToken);

        // Reject refresh tokens issued before the user's last password change
        String pwdChangedAtRaw = stringRedisTemplate.opsForValue().get("pwdChangedAt:" + email);
        if (pwdChangedAtRaw != null) {
            Date issuedAt = jwtTokenProvider.extractIssuedAt(refreshToken);
            if (issuedAt != null && issuedAt.getTime() < Long.parseLong(pwdChangedAtRaw)) {
                log.error("Attempt to refresh with a token issued before a password change");
                throw new UnauthorizedException("Invalid or expired refresh token");
            }
        }

        // Load user details from database
        UserDetails userDetails = userDetailsService.loadUserByUsername(email);

        // Validate token against the actual user
        if (!jwtTokenProvider.validateToken(refreshToken, userDetails)) {
            log.error("Refresh token validation failed for user: {}", email);
            throw new UnauthorizedException("Invalid refresh token");
        }

        // Generate new access token (using UserDetails for consistency)
        String newAccessToken = jwtTokenProvider.generateToken(userDetails);

        // Get user details for response
        User user = userService.findByEmail(email);
        String avatarUrl = getAvatarUrl(user.getImagePath());
        UserResponse userResponse = userMapper.toResponse(user, avatarUrl);

        log.info("Token refreshed successfully for user: {}", email);

        return LoginResponse.builder()
                .accessToken(newAccessToken)
                .refreshToken(refreshToken) // Keep the same refresh token
                .tokenType("Bearer")
                .expiresIn(jwtExpiration / 1000)
                .user(userResponse)
                .build();
    }

    /**
     * Logout user (client-side token deletion and server-side revocation)
     */
    public void logout(String accessToken, String refreshToken) {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null) {
            log.info("User logout: {}", authentication.getName());
        }
        
        // Revoke access token
        if (StringUtils.hasText(accessToken)) {
            revokeToken(accessToken);
        }
        
        // Revoke refresh token
        if (StringUtils.hasText(refreshToken)) {
            revokeToken(refreshToken);
        }
        
        SecurityContextHolder.clearContext();
    }

    private void revokeToken(String token) {
        try {
            if (jwtTokenProvider.validateToken(token)) {
                String jti = jwtTokenProvider.extractJti(token);
                Date expiration = jwtTokenProvider.extractExpiration(token);
                if (jti != null && expiration != null) {
                    long remainingTime = expiration.getTime() - System.currentTimeMillis();
                    if (remainingTime > 0) {
                        stringRedisTemplate.opsForValue().set(
                                "revoked:jti:" + jti,
                                "1",
                                remainingTime,
                                TimeUnit.MILLISECONDS
                        );
                        log.debug("Revoked token with jti {} for {} ms", jti, remainingTime);
                    }
                }
            }
        } catch (Exception e) {
            log.warn("Failed to revoke token during logout: {}", e.getMessage());
        }
    }

    /**
     * Validate current token
     */
    @Transactional(readOnly = true)
    public UserResponse validateToken(String token) {
        if (!jwtTokenProvider.validateToken(token)) {
            throw new UnauthorizedException("Invalid or expired token");
        }

        String email = jwtTokenProvider.extractUsername(token);
        return userService.getUserByEmail(email);
    }

    /**
     * Get current authenticated user
     */
    @Transactional(readOnly = true)
    public UserResponse getCurrentUser() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();

        if (authentication == null || !authentication.isAuthenticated()) {
            throw new UnauthorizedException("No authenticated user found");
        }

        String email = authentication.getName();
        return userService.getUserByEmail(email);
    }
    /**
     * Authenticate via a verified Google ID token: find-or-create the user, then issue
     * the same JWT LoginResponse as a normal login.
     */
    public LoginResponse authenticateWithGoogle(GoogleLoginRequest request) {
        GoogleIdToken.Payload payload = googleTokenVerifier.verify(request.getIdToken());

        String email = payload.getEmail();
        String googleId = payload.getSubject();
        String name = (String) payload.get("name");
        String picture = (String) payload.get("picture");

        User user = userService.findOrCreateGoogleUser(email, name, googleId, picture);

        UserDetails userDetails = userDetailsService.loadUserByUsername(user.getEmail());
        String accessToken = jwtTokenProvider.generateToken(userDetails);
        String refreshToken = jwtTokenProvider.generateRefreshToken(user.getEmail());

        log.info("User authenticated via Google: {}", email);

        String avatarUrl = getAvatarUrl(user.getImagePath());

        return LoginResponse.builder()
                .accessToken(accessToken)
                .refreshToken(refreshToken)
                .tokenType("Bearer")
                .expiresIn(jwtExpiration / 1000)
                .user(userMapper.toResponse(user, avatarUrl))
                .build();
    }

    @Nullable
    private String getAvatarUrl(String imagePath) {
        return (imagePath != null) ? minioStorageService.getPresignedUrl(imagePath) : null;
    }
}
