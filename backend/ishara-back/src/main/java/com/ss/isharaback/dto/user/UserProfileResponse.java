package com.ss.isharaback.dto.user;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UserProfileResponse {
    private Long id;
    private String name;
    private String email;
    private String bio;
    private String role;
    private String organization;
    private String avatarUrl;
    private boolean hasPassword;
}
