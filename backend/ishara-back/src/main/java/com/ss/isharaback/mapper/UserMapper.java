package com.ss.isharaback.mapper;

import com.ss.isharaback.dto.user.UserRegistrationRequest;
import com.ss.isharaback.dto.user.UserResponse;
import com.ss.isharaback.dto.user.UserProfileResponse;
import com.ss.isharaback.dto.user.UserSummaryResponse;
import com.ss.isharaback.dto.user.UserUpdateRequest;
import com.ss.isharaback.model.User;
import com.ss.isharaback.service.MinioStorageService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.stream.Collectors;

@Component
@RequiredArgsConstructor
public class UserMapper {

    private final LanguageMapper languageMapper;
    private final MinioStorageService minioStorageService;

    /**
     * Convert User entity to UserResponse DTO
     */
    public UserResponse toResponse(User user) {
        if (user == null) {
            return null;
        }

        return UserResponse.builder()
                .id(user.getId())
                .name(user.getName())
                .email(user.getEmail())
                .preferredSignLanguage(languageMapper.toDto(user.getPreferredSignLanguage()))
                .preferredCaptionLanguage(languageMapper.toDto(user.getPreferredCaptionLanguage()))
                .preferredSpokenLanguage(languageMapper.toDto(user.getPreferredSpokenLanguage()))
                .createdAt(user.getCreatedAt())
                .updatedAt(user.getUpdatedAt())
                .build();
    }

    /**
     * Convert User entity to UserProfileResponse DTO
     * 
     * @param user      the user entity
     * @param avatarUrl the generated presigned url for the avatar
     */
    public UserProfileResponse toProfileResponse(User user, String avatarUrl) {
        if (user == null) {
            return null;
        }

        return UserProfileResponse.builder()
                .id(user.getId())
                .name(user.getName())
                .email(user.getEmail())
                .bio(user.getBio())
                .role(user.getRole())
                .organization(user.getOrganization())
                .avatarUrl(avatarUrl)
                .hasPassword(user.getPasswordHash() != null)
                .build();
    }

    /**
     * Convert User entity to UserSummaryResponse DTO (lightweight).
     * Includes a presigned avatar URL if the user has an uploaded image.
     */
    public UserSummaryResponse toSummaryResponse(User user) {
        if (user == null) {
            return null;
        }

        String avatarUrl = null;
        if (user.getImagePath() != null) {
            try {
                avatarUrl = minioStorageService.getPresignedUrl(user.getImagePath());
            } catch (Exception e) {
                // Non-critical: avatar URL generation failure should not break participant lists
            }
        }

        return UserSummaryResponse.builder()
                .id(user.getId())
                .name(user.getName())
                .email(user.getEmail())
                .avatarUrl(avatarUrl)
                .build();
    }

    /**
     * Convert a list of User entities to list of UserResponse DTOs
     */
    public List<UserResponse> toResponseList(List<User> users) {
        if (users == null) {
            return null;
        }

        return users.stream()
                .map(this::toResponse)
                .collect(Collectors.toList());
    }

    /**
     * Convert a list of User entities to list of UserSummaryResponse DTOs
     */
    public List<UserSummaryResponse> toSummaryResponseList(List<User> users) {
        if (users == null) {
            return null;
        }

        return users.stream()
                .map(this::toSummaryResponse)
                .collect(Collectors.toList());
    }

    /**
     * Convert UserRegistrationRequest to User entity
     * Note: Password should be hashed before calling this method
     */
    public User toEntity(UserRegistrationRequest request, String hashedPassword) {
        if (request == null) {
            return null;
        }

        return User.builder()
                .name(request.getName())
                .email(request.getEmail())
                .passwordHash(hashedPassword)
                .build();
    }

    /**
     * Update existing User entity from UserUpdateRequest DTO
     * Only updates non-null fields
     */
    public void updateEntityFromDto(UserUpdateRequest dto, User entity) {
        if (dto == null || entity == null) {
            return;
        }

        if (dto.getName() != null) {
            entity.setName(dto.getName());
        }

        if (dto.getBio() != null) {
            entity.setBio(dto.getBio());
        }

        if (dto.getRole() != null) {
            entity.setRole(dto.getRole());
        }

        if (dto.getOrganization() != null) {
            entity.setOrganization(dto.getOrganization());
        }
    }
}
