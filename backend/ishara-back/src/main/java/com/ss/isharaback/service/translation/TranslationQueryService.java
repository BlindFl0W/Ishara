package com.ss.isharaback.service.translation;

import com.ss.isharaback.dto.response.PageResponse;
import com.ss.isharaback.dto.translation.TranslationResponse;
import com.ss.isharaback.mapper.VideoTranslationMapper;
import com.ss.isharaback.model.User;
import com.ss.isharaback.model.VideoTranslation;
import com.ss.isharaback.model.enums.TranslationStatus;
import com.ss.isharaback.repository.UserRepository;
import com.ss.isharaback.repository.VideoTranslationRepository;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Read-only query surface for translation data. All methods run in read-only transactions
 * to prevent accidental writes and allow the JPA provider to optimize accordingly.
 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class TranslationQueryService {

    private final VideoTranslationRepository translationRepository;
    private final UserRepository userRepository;
    private final TranslationAccessGuard accessGuard;
    private final VideoTranslationMapper mapper;

    /**
     * Returns the translation by ID, asserting the requesting user owns it.
     *
     * @throws jakarta.persistence.EntityNotFoundException if not found
     * @throws com.ss.isharaback.exception.AccessDeniedException if caller does not own it
     */
    public TranslationResponse getById(Long translationId, String userEmail) {
        return mapper.toResponse(accessGuard.loadOwned(translationId, userEmail));
    }

    /**
     * Returns paginated translation history for a user, optionally filtered by status.
     */
    public PageResponse<TranslationResponse> getHistoryForUser(
            String userEmail, TranslationStatus status, Pageable pageable) {

        User user = userRepository.findByEmail(userEmail)
                .orElseThrow(() -> new EntityNotFoundException("User not found: " + userEmail));

        Page<VideoTranslation> page = (status != null)
                ? translationRepository.findByUploader_IdAndStatus(user.getId(), status, pageable)
                : translationRepository.findByUploader_Id(user.getId(), pageable);

        return PageResponse.<TranslationResponse>builder()
                .content(page.getContent().stream().map(mapper::toResponse).toList())
                .pageNumber(page.getNumber())
                .pageSize(page.getSize())
                .totalElements(page.getTotalElements())
                .totalPages(page.getTotalPages())
                .first(page.isFirst())
                .last(page.isLast())
                .empty(page.isEmpty())
                .build();
    }
}
