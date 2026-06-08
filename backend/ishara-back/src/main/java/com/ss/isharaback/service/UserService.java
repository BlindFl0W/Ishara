package com.ss.isharaback.service;

import com.ss.isharaback.dto.user.*;
import com.ss.isharaback.exception.DuplicateResourceException;
import com.ss.isharaback.exception.InvalidCredentialsException;
import com.ss.isharaback.exception.ResourceNotFoundException;
import com.ss.isharaback.mapper.UserMapper;
import com.ss.isharaback.model.Language;
import com.ss.isharaback.model.User;
import com.ss.isharaback.model.enums.LanguageType;
import com.ss.isharaback.repository.LanguageRepository;
import com.ss.isharaback.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
@RequiredArgsConstructor
@Slf4j
@Transactional
public class UserService {

    private final UserRepository userRepository;
    private final LanguageRepository languageRepository;
    private final UserMapper userMapper;
    private final PasswordEncoder passwordEncoder;

    /**
     * Register a new user
     */
    public UserResponse register(UserRegistrationRequest request) {
        log.info("Registering new user with email: {}", request.getEmail());

        // Check if email already exists
        if (userRepository.existsByEmail(request.getEmail())) {
            throw new DuplicateResourceException("Email already registered: " + request.getEmail());
        }

        // Check if the username already exists
        if (userRepository.existsByUsername(request.getUsername())) {
            throw new DuplicateResourceException("Username already taken: " + request.getUsername());
        }

        // Hash password
        String hashedPassword = passwordEncoder.encode(request.getPassword());

        // Map DTO to Entity
        User user = userMapper.toEntity(request, hashedPassword);

        // Set language preferences if provided
        user = setPreferredLanguages(user, request.getPreferredSignLanguageCode(), request.getPreferredCaptionLanguageCode());

        log.info("User registered successfully with ID: {}", user.getId());
        return userMapper.toResponse(user);
    }

    /**
     * Get user by ID
     */
    @Transactional(readOnly = true)
    public UserResponse getUserById(Long id) {
        log.debug("Fetching user with ID: {}", id);

        User user = userRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("User not found with ID: " + id));

        return userMapper.toResponse(user);
    }

    /**
     * Get user by email
     */
    @Transactional(readOnly = true)
    public UserResponse getUserByEmail(String email) {
        log.debug("Fetching user with email: {}", email);

        User user = userRepository.findByEmail(email)
                .orElseThrow(() -> new ResourceNotFoundException("User not found with email: " + email));

        return userMapper.toResponse(user);
    }

    /**
     * Get user entity by email (for internal use)
     */
    @Transactional(readOnly = true)
    public User findByEmail(String email) {
        return userRepository.findByEmail(email)
                .orElseThrow(() -> new ResourceNotFoundException("User not found with email: " + email));
    }

    /**
     * Get user entity by ID (for internal use)
     */
    @Transactional(readOnly = true)
    public User findById(Long id) {
        return userRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("User not found with ID: " + id));
    }

    /**
     * Get all users with pagination
     */
    @Transactional(readOnly = true)
    public Page<UserSummaryResponse> getAllUsers(Pageable pageable) {
        log.debug("Fetching all users with pagination");

        Page<User> users = userRepository.findAll(pageable);
        return users.map(userMapper::toSummaryResponse);
    }

    /**
     * Search users by username or email
     */
    @Transactional(readOnly = true)
    public List<UserSummaryResponse> searchUsers(String keyword) {
        log.debug("Searching users with keyword: {}", keyword);

        List<User> users = userRepository.searchByUsernameOrEmail(keyword);
        return userMapper.toSummaryResponseList(users);
    }

    /**
     * Update user profile
     */
    public UserResponse updateUser(Long id, UserUpdateRequest request) {
        log.info("Updating user with ID: {}", id);

        User user = userRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("User not found with ID: " + id));

        // Check if new email is already taken by another user
        if (request.getEmail() != null && !request.getEmail().equals(user.getEmail())) {
            if (userRepository.existsByEmail(request.getEmail())) {
                throw new DuplicateResourceException("Email already in use: " + request.getEmail());
            }
        }

        // Check if new username is already taken by another user
        if (request.getUsername() != null && !request.getUsername().equals(user.getUsername())) {
            if (userRepository.existsByUsername(request.getUsername())) {
                throw new DuplicateResourceException("Username already taken: " + request.getUsername());
            }
        }

        // Update basic fields
        userMapper.updateEntityFromDto(request, user);

        // Update language preferences if provided
        user = setPreferredLanguages(user, request.getPreferredSignLanguageCode(), request.getPreferredCaptionLanguageCode());

        log.info("User updated successfully with ID: {}", user.getId());
        return userMapper.toResponse(user);
    }

    /**
     * Replace the current user's in-meeting language preferences.
     * Null/blank values intentionally clear the corresponding preference.
     */
    public UserResponse updateLanguagePreferences(Long id, UserLanguagePreferencesRequest request) {
        log.info("Updating language preferences for user ID: {}", id);

        User user = userRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("User not found with ID: " + id));

        user.setPreferredSignLanguage(resolveLanguageOrNull(
                request.getSignLanguageCode(),
                LanguageType.SIGN,
                "Sign language not found: "));
        user.setPreferredCaptionLanguage(resolveLanguageOrNull(
                request.getSpokenLanguageCode(),
                LanguageType.SPOKEN,
                "Spoken language not found: "));

        return userMapper.toResponse(userRepository.save(user));
    }

    /**
     * Change user password
     */
    public void changePassword(Long userId, ChangePasswordRequest request) {
        log.info("Changing password for user ID: {}", userId);

        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("User not found with ID: " + userId));

        // Verify the current password
        if (!passwordEncoder.matches(request.getCurrentPassword(), user.getPasswordHash())) {
            throw new InvalidCredentialsException("Current password is incorrect");
        }

        // Update password
        String hashedPassword = passwordEncoder.encode(request.getNewPassword());
        user.setPasswordHash(hashedPassword);

        userRepository.save(user);

        log.info("Password changed successfully for user ID: {}", userId);
    }

    /**
     * Delete user (soft delete could be implemented)
     */
    public void deleteUser(Long id) {
        log.info("Deleting user with ID: {}", id);

        if (!userRepository.existsById(id)) {
            throw new ResourceNotFoundException("User not found with ID: " + id);
        }

        userRepository.deleteById(id);

        log.info("User deleted successfully with ID: {}", id);
    }

    private User setPreferredLanguages(User user, String preferredSignLanguageCode, String preferredCaptionLanguageCode) {
        if (preferredSignLanguageCode != null) {
            Language signLanguage = resolveLanguageOrNull(
                    preferredSignLanguageCode,
                    LanguageType.SIGN,
                    "Sign language not found: ");
            user.setPreferredSignLanguage(signLanguage);
        }

        if (preferredCaptionLanguageCode != null) {
            Language captionLanguage = resolveLanguageOrNull(
                    preferredCaptionLanguageCode,
                    LanguageType.SPOKEN,
                    "Caption language not found: ");
            user.setPreferredCaptionLanguage(captionLanguage);
        }

        user = userRepository.save(user);
        return user;
    }

    private Language resolveLanguageOrNull(String code, LanguageType expectedType, String notFoundPrefix) {
        if (code == null || code.isBlank()) {
            return null;
        }

        Language language = languageRepository.findById(code)
                .orElseThrow(() -> new ResourceNotFoundException(notFoundPrefix + code));

        if (language.getType() != expectedType) {
            throw new IllegalArgumentException("Language " + code + " must be of type " + expectedType);
        }

        return language;
    }
}
