package com.ss.isharaback.service;

import com.ss.isharaback.dto.auth.LoginRequest;
import com.ss.isharaback.dto.auth.LoginResponse;
import com.ss.isharaback.dto.auth.RefreshTokenRequest;
import com.ss.isharaback.dto.auth.GoogleLoginRequest;
import com.ss.isharaback.dto.user.UserRegistrationRequest;
import com.ss.isharaback.dto.user.UserResponse;
import com.ss.isharaback.exception.InvalidCredentialsException;
import com.ss.isharaback.exception.UnauthorizedException;
import com.ss.isharaback.mapper.UserMapper;
import com.ss.isharaback.model.User;
import com.ss.isharaback.security.GoogleTokenVerifier;
import com.ss.isharaback.security.JwtTokenProvider;
import com.google.api.client.googleapis.auth.oauth2.GoogleIdToken;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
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

    @Value("${jwt.expiration}")
    private Long jwtExpiration;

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

            return LoginResponse.builder()
                    .accessToken(accessToken)
                    .refreshToken(refreshToken)
                    .tokenType("Bearer")
                    .expiresIn(jwtExpiration / 1000) // Convert milliseconds to seconds
                    .user(userResponse)
                    .build();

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

        return LoginResponse.builder()
                .accessToken(accessToken)
                .refreshToken(refreshToken)
                .tokenType("Bearer")
                .expiresIn(jwtExpiration / 1000)
                .user(userResponse)
                .build();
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

        // Extract email from refresh token (stored as name in JWT)
        String email = jwtTokenProvider.extractUsername(refreshToken);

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
        UserResponse userResponse = userMapper.toResponse(user);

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
     * Logout user (client-side token deletion)
     */
    public void logout() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null) {
            log.info("User logout: {}", authentication.getName());
        }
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

        return LoginResponse.builder()
                .accessToken(accessToken)
                .refreshToken(refreshToken)
                .tokenType("Bearer")
                .expiresIn(jwtExpiration / 1000)
                .user(userMapper.toResponse(user))
                .build();
    }
}