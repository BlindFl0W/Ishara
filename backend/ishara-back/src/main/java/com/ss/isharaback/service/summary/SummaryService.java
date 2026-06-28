package com.ss.isharaback.service.summary;

import com.ss.isharaback.dto.summary.SummaryResponse;
import com.ss.isharaback.exception.AccessDeniedException;
import com.ss.isharaback.exception.BadRequestException;
import com.ss.isharaback.exception.ResourceNotFoundException;
import com.ss.isharaback.mapper.SummaryMapper;
import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.Summary;
import com.ss.isharaback.model.User;
import com.ss.isharaback.model.enums.MeetingStatus;
import com.ss.isharaback.model.enums.SummaryLanguage;
import com.ss.isharaback.repository.MeetingParticipantRepository;
import com.ss.isharaback.repository.MeetingRepository;
import com.ss.isharaback.repository.SummaryRepository;
import com.ss.isharaback.service.LiveKitService;
import com.ss.isharaback.service.meeting.CaptionDemandService;
import com.ss.isharaback.service.meeting.MeetingAccess;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Host-facing control of meeting summarization plus the attendee-scoped read of a finished summary.
 * <p>
 * Enabling does two independent things: it pins live transcription on for the whole meeting via
 * {@link CaptionDemandService#holdForSummary} (so a full transcript is captured regardless of
 * caption viewers), and it raises a {@code summaryActive} room flag every client renders as the
 * "capturing for summary" indicator. The actual summarization runs after the meeting ends — see
 * {@code SummaryProducer}.
 */
@Service
@RequiredArgsConstructor
@Slf4j
@Transactional
public class SummaryService {

    private final MeetingAccess meetingAccess;
    private final MeetingRepository meetingRepository;
    private final SummaryRepository summaryRepository;
    private final MeetingParticipantRepository participantRepository;
    private final CaptionDemandService captionDemandService;
    private final LiveKitService liveKitService;
    private final SummaryMapper summaryMapper;

    /** Host enables summarization for an in-progress meeting, choosing the output language. */
    public void enableSummary(String code, SummaryLanguage language) {
        Meeting meeting = meetingAccess.getMeetingByCode(code);
        meetingAccess.requireHost(meeting);
        if (meeting.getStatus() == MeetingStatus.ENDED || meeting.getStatus() == MeetingStatus.CANCELED) {
            throw new BadRequestException("Cannot enable summary on a meeting that has ended");
        }
        meeting.setSummaryEnabled(true);
        meeting.setSummaryLanguage(language);
        meetingRepository.save(meeting);

        captionDemandService.holdForSummary(code);
        liveKitService.setRoomSummaryActive(code, true);
        log.info("Summary enabled for meeting {} (language={})", code, language);
    }

    /** Host disables summarization mid-meeting: stop capturing and clear the indicator. */
    public void disableSummary(String code) {
        Meeting meeting = meetingAccess.getMeetingByCode(code);
        meetingAccess.requireHost(meeting);
        meeting.setSummaryEnabled(false);
        meetingRepository.save(meeting);

        captionDemandService.releaseSummaryHold(code);
        liveKitService.setRoomSummaryActive(code, false);
        log.info("Summary disabled for meeting {}", code);
    }

    /** Return the meeting's summary (any status). Restricted to the host and attendees. */
    @Transactional(readOnly = true)
    public SummaryResponse getSummary(String code) {
        Meeting meeting = meetingAccess.getMeetingByCode(code);
        requireHostOrAttendee(meeting);
        Summary summary = summaryRepository.findFirstByMeetingOrderByGeneratedAtDesc(meeting)
                .orElseThrow(() -> new ResourceNotFoundException("No summary for meeting: " + code));
        return summaryMapper.toResponse(summary);
    }

    private void requireHostOrAttendee(Meeting meeting) {
        User current = meetingAccess.getCurrentUser();
        if (meeting.getHost().getId().equals(current.getId())) {
            return;
        }
        boolean attended = participantRepository
                .findFirstByMeetingAndUserOrderByJoinedAtDesc(meeting, current)
                .isPresent();
        if (!attended) {
            throw new AccessDeniedException("Only attendees can view this meeting's summary");
        }
    }
}
