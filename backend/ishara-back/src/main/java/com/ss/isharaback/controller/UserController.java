package com.ss.isharaback.controller;

import com.ss.isharaback.dto.response.ApiResponse;
import com.ss.isharaback.dto.user.ChangePasswordRequest;
import com.ss.isharaback.dto.user.UserLanguagePreferencesRequest;
import com.ss.isharaback.dto.user.UserProfileResponse;
import com.ss.isharaback.dto.user.UserResponse;
import com.ss.isharaback.dto.user.UserUpdateRequest;
import com.ss.isharaback.service.UserService;
import com.ss.isharaback.util.SecurityUtils;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/users")
@RequiredArgsConstructor
public class UserController {

    private final UserService userService;

    @GetMapping("/me/profile")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<ApiResponse<UserProfileResponse>> getUserProfile() {
        String currentUserEmail = SecurityUtils.getCurrentUsername();
        UserResponse currentUser = userService.getUserByEmail(currentUserEmail);
        UserProfileResponse userProfile = userService.getUserProfile(currentUser.getId());
        return ResponseEntity.ok(ApiResponse.success(userProfile));
    }

    @PutMapping("/me")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<ApiResponse<UserResponse>> updateUser(
            @Valid @RequestBody UserUpdateRequest request) {

        String currentUserEmail = SecurityUtils.getCurrentUsername();
        UserResponse currentUser = userService.getUserByEmail(currentUserEmail);

        UserResponse user = userService.updateUser(currentUser.getId(), request);
        return ResponseEntity.ok(ApiResponse.success("Profile updated successfully", user));
    }

    @PostMapping(value = "/me/avatar", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<ApiResponse<UserProfileResponse>> uploadAvatar(
            @RequestParam("avatar") MultipartFile avatar) {

        String currentUserEmail = SecurityUtils.getCurrentUsername();
        UserResponse currentUser = userService.getUserByEmail(currentUserEmail);

        UserProfileResponse userProfile = userService.uploadAvatar(currentUser.getId(), avatar);
        return ResponseEntity.ok(ApiResponse.success("Avatar uploaded successfully", userProfile));
    }

    @PutMapping("/me/languages")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<ApiResponse<UserResponse>> updateCurrentUserLanguagePreferences(
            @RequestBody UserLanguagePreferencesRequest request) {
        String currentUserEmail = SecurityUtils.getCurrentUsername();
        UserResponse currentUser = userService.getUserByEmail(currentUserEmail);

        UserResponse user = userService.updateLanguagePreferences(currentUser.getId(), request);
        return ResponseEntity.ok(ApiResponse.success("Language preferences updated successfully", user));
    }

    @PatchMapping("/me/password")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<ApiResponse<Void>> changePassword(@Valid @RequestBody ChangePasswordRequest request) {

        // Ensure user can only change their own password
        String currentUserEmail = SecurityUtils.getCurrentUsername();
        UserResponse currentUser = userService.getUserByEmail(currentUserEmail);

        userService.changePassword(currentUser.getId(), request);
        return ResponseEntity.ok(ApiResponse.success("Password changed successfully", null));
    }

}
