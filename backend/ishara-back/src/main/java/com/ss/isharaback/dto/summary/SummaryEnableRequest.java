package com.ss.isharaback.dto.summary;

import com.ss.isharaback.model.enums.SummaryLanguage;
import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Host request to enable AI summarization for a meeting, carrying the chosen output language.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SummaryEnableRequest {

    @NotNull(message = "Summary language is required")
    private SummaryLanguage language;
}
