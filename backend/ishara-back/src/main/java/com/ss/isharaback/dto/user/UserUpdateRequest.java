package com.ss.isharaback.dto.user;

import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UserUpdateRequest {

    @Size(min = 3, max = 50, message = "Name must be between 3 and 50 characters")
    private String name;

    @Size(max = 150, message = "Bio must not exceed 150 characters")
    private String bio;

    @Size(max = 50, message = "Role must not exceed 50 characters")
    private String role;

    @Size(max = 100, message = "Organization must not exceed 100 characters")
    private String organization;
}