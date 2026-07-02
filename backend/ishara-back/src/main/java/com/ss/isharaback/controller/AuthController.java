package com.ss.isharaback.controller;

import com.ss.isharaback.dto.auth.*;
import com.ss.isharaback.dto.response.ApiResponse;
import com.ss.isharaback.dto.user.*;
import com.ss.isharaback.service.AuthService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.util.StringUtils;
import com.ss.isharaback.security.ratelimit.RateLimit;

@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
public class AuthController {

    private final AuthService authService;

    @Value("${app.auth.refresh-cookie.secure:false}")
    private boolean refreshCookieSecure;

    @Value("${jwt.refresh-expiration:604800000}")
    private long jwtRefreshExpirationMs;

    private ResponseCookie buildRefreshCookie(String refreshToken, long maxAgeSeconds) {
        return ResponseCookie.from("refresh_token", refreshToken == null ? "" : refreshToken)
                .httpOnly(true)
                .secure(refreshCookieSecure)
                .sameSite("Strict")
                .path("/api/auth")
                .maxAge(maxAgeSeconds)
                .build();
    }

    @PostMapping("/register")
    @RateLimit(limit = 5, windowSeconds = 3600)
    public ResponseEntity<ApiResponse<RegistrationResponse>> register(
            @Valid @RequestBody UserRegistrationRequest request) {
        RegistrationResponse response = authService.register(request);
        return ResponseEntity
                .status(HttpStatus.CREATED)
                .body(ApiResponse.success("User registered successfully. Verification required.", response));
    }

    @PostMapping("/verify-email")
    @RateLimit(limit = 10, windowSeconds = 60)
    public ResponseEntity<ApiResponse<LoginResponse>> verifyEmail(
            @Valid @RequestBody VerifyEmailRequest request) {
        LoginResponse response = authService.verifyEmail(request);
        ResponseCookie cookie = buildRefreshCookie(response.getRefreshToken(), jwtRefreshExpirationMs / 1000);
        response.setRefreshToken(null);
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, cookie.toString())
                .body(ApiResponse.success("Email verified successfully", response));
    }

    @PostMapping("/resend-verification")
    @RateLimit(limit = 5, windowSeconds = 600)
    public ResponseEntity<ApiResponse<ResendVerificationResponse>> resendVerification(
            @Valid @RequestBody ResendVerificationRequest request) {
        ResendVerificationResponse response = authService.resendVerification(request);
        return ResponseEntity.ok(ApiResponse.success(
                "Verification code sent if account exists and is unverified", response));
    }

    @PostMapping("/login")
    @RateLimit(limit = 10, windowSeconds = 60)
    public ResponseEntity<ApiResponse<LoginResponse>> login(
            @Valid @RequestBody LoginRequest request) {
        LoginResponse response = authService.login(request);
        ResponseCookie cookie = buildRefreshCookie(response.getRefreshToken(), jwtRefreshExpirationMs / 1000);
        response.setRefreshToken(null);
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, cookie.toString())
                .body(ApiResponse.success("Login successful", response));
    }

    @PostMapping("/forgot-password")
    @RateLimit(limit = 5, windowSeconds = 3600)
    public ResponseEntity<ApiResponse<ForgotPasswordResponse>> forgotPassword(
            @Valid @RequestBody ForgotPasswordRequest request) {
        ForgotPasswordResponse response = authService.forgotPassword(request);
        return ResponseEntity.ok(ApiResponse.success("Password reset code sent if account exists", response));
    }

    @PostMapping("/reset-password")
    @RateLimit(limit = 10, windowSeconds = 60)
    public ResponseEntity<ApiResponse<Void>> resetPassword(
            @Valid @RequestBody ResetPasswordRequest request) {
        authService.resetPassword(request);
        return ResponseEntity.ok(ApiResponse.success("Password successfully reset", null));
    }

    @PostMapping("/refresh")
    public ResponseEntity<ApiResponse<LoginResponse>> refreshToken(
            @CookieValue(name = "refresh_token", required = false) String refreshTokenCookie) {
        if (!StringUtils.hasText(refreshTokenCookie)) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(ApiResponse.error("No refresh token provided"));
        }

        LoginResponse response = authService.refreshToken(refreshTokenCookie);
        ResponseCookie cookie = buildRefreshCookie(response.getRefreshToken(), jwtRefreshExpirationMs / 1000);
        response.setRefreshToken(null);
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, cookie.toString())
                .body(ApiResponse.success("Token refreshed", response));
    }

    @PostMapping("/logout")
    public ResponseEntity<ApiResponse<Void>> logout(
            HttpServletRequest httpServletRequest,
            @CookieValue(name = "refresh_token", required = false) String refreshTokenCookie,
            @RequestBody(required = false) LogoutRequest request) {
        
        String bearerToken = httpServletRequest.getHeader("Authorization");
        String accessToken = null;
        if (StringUtils.hasText(bearerToken) && bearerToken.startsWith("Bearer ")) {
            accessToken = bearerToken.substring(7);
        }
        
        String refreshToken = refreshTokenCookie != null ? refreshTokenCookie : 
                              (request != null ? request.getRefreshToken() : null);
        
        authService.logout(accessToken, refreshToken);
        ResponseCookie cookie = buildRefreshCookie("", 0);
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, cookie.toString())
                .body(ApiResponse.success("Logout successful", null));
    }

    @GetMapping("/me")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<ApiResponse<UserResponse>> getCurrentUser() {
        UserResponse user = authService.getCurrentUser();
        return ResponseEntity.ok(ApiResponse.success(user));
    }

    @PostMapping("/oauth/google")
    public ResponseEntity<ApiResponse<LoginResponse>> googleLogin(
            @Valid @RequestBody GoogleLoginRequest request) {
        LoginResponse response = authService.authenticateWithGoogle(request);
        ResponseCookie cookie = buildRefreshCookie(response.getRefreshToken(), jwtRefreshExpirationMs / 1000);
        response.setRefreshToken(null);
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, cookie.toString())
                .body(ApiResponse.success("Google login successful", response));
    }
}
