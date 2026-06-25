package com.ss.isharaback.service.translation;

import com.ss.isharaback.exception.AccessDeniedException;
import com.ss.isharaback.model.VideoTranslation;
import com.ss.isharaback.repository.VideoTranslationRepository;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * Owns the "find + assert ownership" pattern used across all translation operations.
 * Extracts the repeated {@code getOwnedTranslation} logic that formerly lived inside
 * {@code VideoTranslationService}.
 */
@Component
@RequiredArgsConstructor
public class TranslationAccessGuard {

    private final VideoTranslationRepository translationRepository;

    /**
     * Loads the translation by ID and verifies the requesting user owns it.
     *
     * @throws EntityNotFoundException if no row with {@code id} exists
     * @throws AccessDeniedException   if the row's uploader e-mail does not match {@code userEmail}
     */
    public VideoTranslation loadOwned(Long id, String userEmail) {
        VideoTranslation translation = translationRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Translation not found: " + id));

        if (!translation.getUploader().getEmail().equals(userEmail)) {
            throw new AccessDeniedException("You do not own this translation");
        }

        return translation;
    }
}
