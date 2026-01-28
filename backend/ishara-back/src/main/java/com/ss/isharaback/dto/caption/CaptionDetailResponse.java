package com.ss.isharaback.dto.caption;

import com.ss.isharaback.dto.CaptionSegment;
import com.ss.isharaback.dto.language.LanguageDto;
import com.ss.isharaback.dto.user.UserSummaryResponse;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.OffsetDateTime;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CaptionDetailResponse {
    private Long id;
    private Long meetingId;
    private UserSummaryResponse user;
    private LanguageDto language;
    private List<CaptionSegment> captionData;
    private OffsetDateTime generatedAt;
}
