package com.ss.isharaback.dto.caption;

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
public class CaptionResponse {
    private Long id;
    private Long meetingId;
    private UserSummaryResponse user;
    private LanguageDto language;
    private OffsetDateTime generatedAt;
    private Integer segmentCount;
}
