package com.ss.isharaback.service.translation;

import com.ss.isharaback.dto.translation.TranslationResponse;
import com.ss.isharaback.mapper.VideoTranslationMapper;
import com.ss.isharaback.model.VideoTranslation;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Service;

/**
 * Pushes real-time translation status updates to the owning user's private STOMP queue.
 * Extracted from {@code TranslationCallbackService} so any component that changes a translation's
 * status can notify the user without depending on the entire callback service.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class TranslationNotifier {

    private final SimpMessagingTemplate messagingTemplate;
    private final VideoTranslationMapper mapper;

    /**
     * Sends the current translation status to the owning user's private STOMP destination
     * ({@code /queue/translation/status}). Failures are swallowed and logged — a missed push
     * is non-fatal because the client can always poll {@code GET /api/translations/{id}}.
     */
    public void pushStatus(VideoTranslation translation) {
        try {
            String userEmail = translation.getUploader().getEmail();
            TranslationResponse response = mapper.toResponse(translation);

            messagingTemplate.convertAndSendToUser(
                    userEmail,
                    "/queue/translation/status",
                    response
            );

            log.info("Pushed translation status to user={}, translationId={}",
                    userEmail, translation.getId());
        } catch (Exception e) {
            log.warn("Failed to push translation status notification: {}", e.getMessage());
        }
    }
}
