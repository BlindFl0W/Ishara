package com.ss.isharaback.dto.user;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;

@Getter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UserSummaryResponse {
    private Long id;
    private String name;
    private String email;
    /** Presigned MinIO URL for the user's avatar. Null if no avatar uploaded. */
    private String avatarUrl;
}