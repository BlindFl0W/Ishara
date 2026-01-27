package com.ss.isharaback.dto.language;

import com.ss.isharaback.model.enums.LanguageType;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class LanguageDto {
    private String code;
    private String name;
    private LanguageType type;
}
