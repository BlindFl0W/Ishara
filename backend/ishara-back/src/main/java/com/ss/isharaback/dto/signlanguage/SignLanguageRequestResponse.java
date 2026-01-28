package com.ss.isharaback.dto.signlanguage;

import com.ss.isharaback.dto.language.LanguageDto;
import com.ss.isharaback.dto.user.UserSummaryResponse;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.OffsetDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SignLanguageRequestResponse {
    private Long id;
    private Long meetingId;
    private UserSummaryResponse requester;
    private LanguageDto signLanguage;
    private LanguageDto targetLanguage;
    private OffsetDateTime requestedAt;
    private Boolean approved;
    private UserSummaryResponse approvedBy;
    private OffsetDateTime approvedAt;
}
