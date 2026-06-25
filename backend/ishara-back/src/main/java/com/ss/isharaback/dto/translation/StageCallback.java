package com.ss.isharaback.dto.translation;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Lightweight progress ping from the worker while a translation is processing (e.g. EXTRACTING,
 * RECOGNIZING, TRANSLATING). Best-effort and non-terminal — it only updates the displayed stage.
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class StageCallback {
    private String stage;
}
