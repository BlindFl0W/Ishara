package com.ss.isharaback.controller;

import com.ss.isharaback.dto.auth.*;
import com.ss.isharaback.dto.response.ApiResponse;
import com.ss.isharaback.dto.user.*;
import com.ss.isharaback.service.AuthService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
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
        return ResponseEntity.ok(ApiResponse.success("Email verified successfully", response));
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
        return ResponseEntity.ok(ApiResponse.success("Login successful", response));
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
            @Valid @RequestBody RefreshTokenRequest request) {
        LoginResponse response = authService.refreshToken(request);
        return ResponseEntity.ok(ApiResponse.success("Token refreshed", response));
    }

    @PostMapping("/logout")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<ApiResponse<Void>> logout(
            HttpServletRequest httpServletRequest,
            @RequestBody(required = false) LogoutRequest request) {
        
        String bearerToken = httpServletRequest.getHeader("Authorization");
        String accessToken = null;
        if (StringUtils.hasText(bearerToken) && bearerToken.startsWith("Bearer ")) {
            accessToken = bearerToken.substring(7);
        }
        
        String refreshToken = request != null ? request.getRefreshToken() : null;
        
        authService.logout(accessToken, refreshToken);
        return ResponseEntity.ok(ApiResponse.success("Logout successful", null));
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
        return ResponseEntity.ok(ApiResponse.success("Google login successful", response));
    }
}