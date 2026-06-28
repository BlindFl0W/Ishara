package com.ss.isharaback.service.summary;

import com.ss.isharaback.dto.summary.SummaryCallbackRequest;
import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.Summary;
import com.ss.isharaback.model.User;
import com.ss.isharaback.model.enums.SummaryStatus;
import com.ss.isharaback.repository.MeetingParticipantRepository;
import com.ss.isharaback.repository.SummaryRepository;
import com.ss.isharaback.service.email.EmailService;
import com.ss.isharaback.service.meeting.MeetingAccess;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Applies the summary worker's terminal result and, on success, emails every attendee a link to
 * view the summary. Idempotent: a duplicate callback for an already-completed summary is ignored,
 * so the worker's HTTP retries never re-send emails.
 */
@Service
@RequiredArgsConstructor
@Slf4j
@Transactional
public class SummaryCallbackService {

    private final SummaryRepository summaryRepository;
    private final MeetingAccess meetingAccess;
    private final MeetingParticipantRepository participantRepository;
    private final EmailService emailService;

    @Value("${app.frontend.base-url:http://localhost}")
    private String frontendBaseUrl;

    public void handleResult(String meetingCode, SummaryCallbackRequest request) {
        Meeting meeting = meetingAccess.getMeetingByCode(meetingCode);
        Summary summary = summaryRepository.findFirstByMeetingOrderByGeneratedAtDesc(meeting)
                .orElse(null);
        if (summary == null) {
            log.warn("Summary callback for meeting {} but no Summary row exists — ignoring", meetingCode);
            return;
        }
        if (summary.getStatus() == SummaryStatus.COMPLETED) {
            log.debug("Duplicate summary callback for meeting {} ignored", meetingCode);
            return;
        }

        boolean completed = "COMPLETED".equalsIgnoreCase(request.getStatus());
        summary.setAiModelUsed(request.getAiModelUsed());
        if (completed) {
            summary.setStatus(SummaryStatus.COMPLETED);
            summary.setSummaryText(request.getSummaryText());
        } else {
            summary.setStatus(SummaryStatus.FAILED);
            summary.setErrorMessage(request.getErrorMessage() != null
                    ? request.getErrorMessage() : "Summarization failed");
        }
        summaryRepository.save(summary);
        log.info("Summary for meeting {} -> {}", meetingCode, summary.getStatus());

        if (completed) {
            notifyAttendees(meeting);
        }
    }

    private void notifyAttendees(Meeting meeting) {
        String link = frontendBaseUrl + "/meetings/" + meeting.getMeetingCode() + "/summary";
        for (User user : participantRepository.findDistinctUsersByMeeting(meeting)) {
            if (user.getEmail() == null || user.getEmail().isBlank()) {
                continue;
            }
            try {
                emailService.sendSummaryReady(user.getEmail(), meeting.getTitle(), link);
            } catch (Exception e) {
                log.warn("Failed to send summary email to {}: {}", user.getEmail(), e.getMessage());
            }
        }
    }
}
