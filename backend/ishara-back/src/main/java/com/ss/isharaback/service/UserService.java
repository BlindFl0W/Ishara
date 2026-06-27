package com.ss.isharaback.service;

import com.ss.isharaback.dto.user.*;
import com.ss.isharaback.exception.BadRequestException;
import com.ss.isharaback.exception.DuplicateResourceException;
import com.ss.isharaback.exception.ResourceNotFoundException;
import com.ss.isharaback.mapper.UserMapper;
import com.ss.isharaback.model.Language;
import com.ss.isharaback.model.User;
import com.ss.isharaback.model.enums.LanguageType;
import com.ss.isharaback.repository.LanguageRepository;
import com.ss.isharaback.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.jetbrains.annotations.Nullable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.util.Optional;


@Service
@RequiredArgsConstructor
@Slf4j
@Transactional
public class UserService {

    private final UserRepository userRepository;
    private final LanguageRepository languageRepository;
    private final UserMapper userMapper;
    private final PasswordEncoder passwordEncoder;
    private final MinioStorageService minioStorageService;

    @Value("${app.oauth.default-language-code:EN}")
    private String defaultLanguageCode;

    /**
     * Register a new user
     */
    public User register(UserRegistrationRequest request) {
        log.info("Registering new user with email: {}", request.getEmail());

        // Check if email already exists
        if (userRepository.existsByEmail(request.getEmail())) {
            throw new DuplicateResourceException("Email already registered: " + request.getEmail());
        }

        // Check if the name already exists
        if (userRepository.existsByName(request.getName())) {
            throw new DuplicateResourceException("Username already taken: " + request.getName());
        }

        // Hash password
        String hashedPassword = passwordEncoder.encode(request.getPassword());

        // Map DTO to Entity
        User user = userMapper.toEntity(request, hashedPassword);

        // Set language preferences if provided
        user = setPreferredLanguages(user, request);

        log.info("User registered successfully with ID: {}", user.getId());
        return userRepository.save(user);
    }

    /**
     * Get user profile by ID (includes avatar URL)
     */
    @Transactional(readOnly = true)
    public UserProfileResponse getUserProfile(Long id) {
        log.debug("Fetching user profile with ID: {}", id);

        User user = userRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("User not found with ID: " + id));

        String avatarUrl = getAvatarUrl(user.getImagePath());

        return userMapper.toProfileResponse(user, avatarUrl);
    }

    /**
     * Get user by email
     */
    @Transactional(readOnly = true)
    public UserResponse getUserByEmail(String email) {
        log.debug("Fetching user with email: {}", email);

        User user = userRepository.findByEmail(email)
                .orElseThrow(() -> new ResourceNotFoundException("User not found with email: " + email));

        String avatarUrl = getAvatarUrl(user.getImagePath());

        return userMapper.toResponse(user, avatarUrl);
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
     * Non-throwing email lookup for anti-enumeration flows (forgot/reset password, resend
     * verification). Returns empty instead of throwing so callers can swallow a missing user
     * without marking the surrounding transaction rollback-only.
     */
    @Transactional(readOnly = true)
    public Optional<User> findOptionalByEmail(String email) {
        return userRepository.findByEmail(email);
    }

    /**
     * Update user profile
     */
    public UserResponse updateUser(Long id, UserUpdateRequest request) {
        log.info("Updating user with ID: {}", id);

        User user = userRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("User not found with ID: " + id));

        // Update basic fields
        userMapper.updateEntityFromDto(request, user);

        log.info("User updated successfully with ID: {}", user.getId());

        String avatarUrl = getAvatarUrl(user.getImagePath());
        return userMapper.toResponse(user, avatarUrl);
    }

    /**
     * Upload user avatar
     */
    public UserProfileResponse uploadAvatar(Long id, MultipartFile file) {
        log.info("Uploading avatar for user ID: {}", id);

        User user = userRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("User not found with ID: " + id));

        String oldImagePath = user.getImagePath();

        // Upload new avatar
        String objectKey = minioStorageService.uploadImage(file, id);
        user.setImagePath(objectKey);

        // Delete old avatar if exists
        if (oldImagePath != null) {
            try {
                minioStorageService.deleteObject(oldImagePath);
            } catch (Exception e) {
                log.warn("Failed to delete old avatar for user ID: {}", id, e);
            }
        }

        user.setGooglePictureUrl(null);   // user chose their own avatar; stop auto-syncing from Google
        user = userRepository.save(user);

        String avatarUrl = minioStorageService.getPresignedUrl(objectKey);
        return userMapper.toProfileResponse(user, avatarUrl);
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
                request.getCaptionLanguageCode(),
                LanguageType.CAPTION_SPOKEN,
                "Caption language not found: "));
        user.setPreferredSpokenLanguage(resolveLanguageOrNull(
                request.getSpokenLanguageCode(),
                LanguageType.CAPTION_SPOKEN,
                "Spoken language not found: "));

        String avatarUrl = getAvatarUrl(user.getImagePath());

        return userMapper.toResponse(userRepository.save(user), avatarUrl);
    }

    /**
     * Change user password
     */
    public void changePassword(Long userId, ChangePasswordRequest request) {
        log.info("Changing password for user ID: {}", userId);

        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("User not found with ID: " + userId));

        // If the user already has a password, require and verify the current one.
        // Google-only users (passwordHash == null) may set a first password without it.
        if (user.getPasswordHash() != null) {
            if (request.getCurrentPassword() == null
                    || !passwordEncoder.matches(request.getCurrentPassword(), user.getPasswordHash())) {
                // 400, not 401 — semantically this is a validation error, not an auth failure.
                // Throwing 401 here would cause the frontend refresh interceptor to swallow the
                // error and retry, so the user would never see "Current password is incorrect".
                throw new BadRequestException("Current password is incorrect");
            }
        }

        user.setPasswordHash(passwordEncoder.encode(request.getNewPassword()));
        userRepository.save(user);

        log.info("Password changed successfully for user ID: {}", userId);
    }

    /**
     * Resolve the user behind a verified Google sign-in: by googleId, else link by email,
     * else create a new account with default (English) language preferences and no password.
     * Also syncs the Google avatar. Returns the persisted entity.
     * <p>
     * A DataIntegrityViolationException on concurrent first-logins is caught and resolved
     * with a follow-up find so the user gets a clean response instead of a 500.
     */
    public User findOrCreateGoogleUser(String email, String name, String googleId, String pictureUrl) {
        try {
            User user = userRepository.findByGoogleId(googleId)
                    .or(() -> userRepository.findByEmail(email)
                            .map(existing -> {
                                if (existing.getGoogleId() == null) {
                                    existing.setGoogleId(googleId);
                                }
                                existing.setEmailVerified(true);
                                return existing;
                            }))
                    .orElseGet(() -> createGoogleUser(email, name, googleId));

            syncGoogleAvatar(user, pictureUrl);
            return userRepository.save(user);
        } catch (DataIntegrityViolationException ex) {
            // Two simultaneous first-time logins both passed the find check and raced to insert.
            // The loser retries as a find, which now succeeds.
            log.warn("Concurrent Google sign-in for sub={}, retrying as find", googleId);
            return userRepository.findByGoogleId(googleId)
                    .or(() -> userRepository.findByEmail(email))
                    .orElseThrow(() -> new RuntimeException("Google sign-in race: user not found after constraint violation", ex));
        }
    }

    private User createGoogleUser(String email, String name, String googleId) {
        // Guard: derive a display name safely even if email is malformed or name is absent
        String displayName;
        if (name != null && !name.isBlank()) {
            displayName = name.trim();
        } else if (email != null && email.contains("@")) {
            displayName = email.substring(0, email.indexOf('@'));
        } else {
            displayName = "user_" + googleId.substring(0, Math.min(8, googleId.length()));
        }
        if (displayName.length() > 100) {
            displayName = displayName.substring(0, 100);
        }

        Language defaultLanguage = languageRepository.findById(defaultLanguageCode)
                .orElseThrow(() -> new ResourceNotFoundException(
                        "Default OAuth language not found: " + defaultLanguageCode));

        User user = User.builder()
                .email(email)
                .name(displayName)
                .googleId(googleId)
                .passwordHash(null)
                .emailVerified(true)
                .preferredCaptionLanguage(defaultLanguage)
                .preferredSpokenLanguage(defaultLanguage)
                .build();

        return userRepository.save(user);
    }

    /**
     * Ingest / refresh the Google avatar into MinIO, but never overwrite a user-uploaded one.
     * googlePictureUrl tracks the source so we can detect when the Google photo changed.
     */
    private void syncGoogleAvatar(User user, String pictureUrl) {
        if (pictureUrl == null || pictureUrl.isBlank()) {
            return;
        }
        boolean noAvatarYet = user.getImagePath() == null && user.getGooglePictureUrl() == null;
        // Strip Google's `=s<N>-c` size suffix before comparing so CDN URL rotation
        // (e.g. =s96-c → =s200-c) doesn't trigger a spurious re-ingest on every login.
        boolean googlePhotoChanged = user.getGooglePictureUrl() != null
                && !normalizeGooglePictureUrl(pictureUrl).equals(normalizeGooglePictureUrl(user.getGooglePictureUrl()));
        if (!noAvatarYet && !googlePhotoChanged) {
            return;   // user uploaded their own avatar, or nothing changed
        }

        String previousAutoKey = (user.getGooglePictureUrl() != null) ? user.getImagePath() : null;
        try {
            String newKey = minioStorageService.uploadImageFromUrl(pictureUrl, user.getId());
            user.setImagePath(newKey);
            user.setGooglePictureUrl(pictureUrl);
            if (previousAutoKey != null) {
                try { minioStorageService.deleteObject(previousAutoKey); } catch (Exception ignored) { }
            }
        } catch (Exception e) {
            log.warn("Could not ingest Google avatar for user id {}: {}", user.getId(), e.getMessage());
        }
    }

    /**
     * Strips the sizing suffix Google appends to profile photo URLs (e.g. =s96-c, =s200-c)
     * so that the same underlying photo with different size parameters is treated as unchanged.
     */
    private static String normalizeGooglePictureUrl(String url) {
        if (url == null) return "";
        // Google appends =s<number>-c or similar at the end; strip everything after the last '='
        int idx = url.lastIndexOf('=');
        return (idx > 0) ? url.substring(0, idx) : url;
    }

    private User setPreferredLanguages(User user, UserRegistrationRequest request) {
        String preferredSignLanguageCode = request.getPreferredSignLanguageCode();
        String preferredCaptionLanguageCode = request.getPreferredCaptionLanguageCode();
        String preferredSpokenLanguageCode = request.getPreferredSpokenLanguageCode();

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
                    LanguageType.CAPTION_SPOKEN,
                    "Caption language not found: ");
            user.setPreferredCaptionLanguage(captionLanguage);
        }

        if (preferredSpokenLanguageCode != null) {
            Language spokenLanguage = resolveLanguageOrNull(
                    preferredSpokenLanguageCode,
                    LanguageType.CAPTION_SPOKEN,
                    "Spoken language not found: ");
            user.setPreferredSpokenLanguage(spokenLanguage);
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

    @Nullable
    private String getAvatarUrl(String imagePath) {
        return (imagePath != null) ? minioStorageService.getPresignedUrl(imagePath) : null;
    }
}
