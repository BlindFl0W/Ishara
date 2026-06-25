package com.ss.isharaback.dto.translation;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Returned from upload init: the reserved translation id plus the presigned URL the browser PUTs
 * the video bytes to. After a successful PUT the client calls the commit endpoint with the id.
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class InitUploadResponse {
    private Long translationId;
    private String uploadUrl;
    private String objectKey;
}
