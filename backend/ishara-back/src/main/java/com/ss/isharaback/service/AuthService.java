package com.ss.isharaback.service;

import com.ss.isharaback.dto.auth.LoginRequest;
import com.ss.isharaback.dto.auth.LoginResponse;
import com.ss.isharaback.dto.auth.RefreshTokenRequest;
import com.ss.isharaback.dto.user.UserRegistrationRequest;
import com.ss.isharaback.dto.user.UserResponse;
import com.ss.isharaback.exception.InvalidCredentialsException;
import com.ss.isharaback.exception.UnauthorizedException;
import com.ss.isharaback.mapper.UserMapper;
import com.ss.isharaback.model.User;
import com.ss.isharaback.security.JwtTokenProvider;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Slf4j
@Transactional
public class AuthService {

    private final AuthenticationManager authenticationManager;
    private final JwtTokenProvider jwtTokenProvider;
    private final UserService userService;
    private final UserMapper userMapper;

    /**
     * Authenticate user and generate JWT tokens
     */
    public LoginResponse login(LoginRequest request) {
        log.info("Login attempt for email: {}", request.getEmail());

        try {
            // Authenticate user
            Authentication authentication = authenticationManager.authenticate(
                    new UsernamePasswordAuthenticationToken(
                            request.getEmail(),
                            request.getPassword()
                    )
            );

            // Set authentication in security context
            SecurityContextHolder.getContext().setAuthentication(authentication);

            // Generate tokens
            String accessToken = jwtTokenProvider.generateToken(authentication);
            String refreshToken = jwtTokenProvider.generateRefreshToken(authentication.getName());

            // Get user details
            User user = userService.findByEmail(request.getEmail());
            UserResponse userResponse = userMapper.toResponse(user);

            log.info("User logged in successfully: {}", request.getEmail());

            return new LoginResponse(
                    accessToken,
                    refreshToken,
                    86400L, // 24 hours in seconds
                    userResponse
            );

        } catch (BadCredentialsException ex) {
            log.error("Invalid credentials for email: {}", request.getEmail());
            throw new InvalidCredentialsException("Invalid email or password");
        }
    }

    /**
     * Register new user and generate JWT tokens
     */
    public LoginResponse register(UserRegistrationRequest request) {
        log.info("Registration attempt for email: {}", request.getEmail());

        // Register user
        UserResponse userResponse = userService.register(request);

        // Authenticate and generate tokens
        Authentication authentication = authenticationManager.authenticate(
                new UsernamePasswordAuthenticationToken(
                        request.getEmail(),
                        request.getPassword()
                )
        );

        SecurityContextHolder.getContext().setAuthentication(authentication);

        String accessToken = jwtTokenProvider.generateToken(authentication);
        String refreshToken = jwtTokenProvider.generateRefreshToken(authentication.getName());

        log.info("User registered and logged in successfully: {}", request.getEmail());

        return new LoginResponse(
                accessToken,
                refreshToken,
                86400L,
                userResponse
        );
    }

    /**
     * Refresh access token using refresh token
     */
    public LoginResponse refreshToken(RefreshTokenRequest request) {
        log.info("Token refresh attempt");

        String refreshToken = request.getRefreshToken();

        // Validate refresh token
        if (!jwtTokenProvider.validateToken(refreshToken)) {
            log.error("Invalid refresh token");
            throw new UnauthorizedException("Invalid or expired refresh token");
        }

        // Extract username from refresh token
        String username = jwtTokenProvider.extractUsername(refreshToken);

        // Generate new access token
        String newAccessToken = jwtTokenProvider.generateToken(username);

        // Get user details
        User user = userService.findByEmail(username);
        UserResponse userResponse = userMapper.toResponse(user);

        log.info("Token refreshed successfully for user: {}", username);

        return new LoginResponse(
                newAccessToken,
                refreshToken, // Keep the same refresh token
                86400L,
                userResponse
        );
    }

    /**
     * Logout user (client-side token deletion)
     */
    public void logout() {
        log.info("User logout");
        SecurityContextHolder.clearContext();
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
}
