package com.ss.isharaback.dto.auth;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class RegistrationResponse {
    private String email;
    private boolean verificationRequired;
    /** Seconds the client should wait before the verification code can be resent. */
    private int resendInSeconds;
}
