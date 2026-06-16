package com.ss.isharaback.dto.user;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UserLanguagePreferencesRequest {
    private String signLanguageCode;
    private String captionLanguageCode;
    private String spokenLanguageCode;
}
