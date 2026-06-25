package com.ss.isharaback.dto.auth;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ResendVerificationResponse {
    /** Seconds the client should wait before the next resend is allowed. */
    private int resendInSeconds;
}
