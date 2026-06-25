package com.ss.isharaback.service.meeting;

import com.ss.isharaback.exception.AccessDeniedException;
import com.ss.isharaback.exception.BadRequestException;
import com.ss.isharaback.exception.ResourceNotFoundException;
import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.User;
import com.ss.isharaback.model.enums.MeetingStatus;
import com.ss.isharaback.repository.MeetingRepository;
import com.ss.isharaback.repository.UserRepository;
import com.ss.isharaback.util.SecurityUtils;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Shared meeting lookups, current-user resolution, and the host-authorization /
 * meeting-state guards used across the meeting services.
 * <p>
 * Extracted from the former {@code MeetingService} god class so every meeting service
 * shares one implementation of these cross-cutting concerns. Methods assume they run
 * inside the caller's transaction; {@link #getMeetingByCode} additionally opens its own
 * read-only transaction so it is safe to call standalone (e.g. from the LiveKit webhook
 * controller).
 */
@Component
@RequiredArgsConstructor
public class MeetingAccess {

    private final MeetingRepository meetingRepository;
    private final UserRepository userRepository;

    @Transactional(readOnly = true)
    public Meeting getMeetingByCode(String meetingCode) {
        return meetingRepository.findByMeetingCode(meetingCode)
                .orElseThrow(() -> new ResourceNotFoundException("Meeting not found: " + meetingCode));
    }

    public User getCurrentUser() {
        String email = SecurityUtils.getCurrentUsername();
        return userRepository.findByEmail(email)
                .orElseThrow(() -> new ResourceNotFoundException("User not found"));
    }

    public User getUserById(Long userId) {
        return userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("User not found: " + userId));
    }

    /** Authorize that the current principal is the meeting host (else 403). */
    public void requireHost(Meeting meeting) {
        String currentEmail = SecurityUtils.getCurrentUsername();
        if (!meeting.getHost().getEmail().equals(currentEmail)) {
            throw new AccessDeniedException("Only the host can perform this action");
        }
    }

    /**
     * Guard that a meeting is in a joinable state.
     * READY = instant/later meeting exists in DB; host hasn't connected to LiveKit yet.
     * ACTIVE = at least one participant has connected (room_started webhook fired).
     */
    public void validateMeetingActive(Meeting meeting) {
        if (meeting.getStatus() != MeetingStatus.ACTIVE && meeting.getStatus() != MeetingStatus.READY) {
            throw new BadRequestException("Meeting is not currently joinable");
        }
    }
}
