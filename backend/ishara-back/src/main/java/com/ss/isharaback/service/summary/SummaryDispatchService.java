package com.ss.isharaback.service.summary;

import com.ss.isharaback.dto.summary.SummaryMessage;
import com.ss.isharaback.dto.summary.SummarySegment;
import com.ss.isharaback.model.Caption;
import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.MeetingChat;
import com.ss.isharaback.model.Summary;
import com.ss.isharaback.model.enums.SummaryStatus;
import com.ss.isharaback.repository.CaptionRepository;
import com.ss.isharaback.repository.MeetingChatRepository;
import com.ss.isharaback.repository.SummaryRepository;
import com.ss.isharaback.service.LiveKitService;
import com.ss.isharaback.service.meeting.CaptionDemandService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * Kicks off summarization when a meeting ends. Called from the meeting-end paths inside their
 * transaction, so lazy associations resolve here and the RabbitMQ publish is deferred to
 * after-commit (a worker can never see a Summary row that is not yet visible). No-op unless the
 * host had enabled summarization.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class SummaryDispatchService {

    private static final String SOURCE_CHAT = "CHAT";

    private final CaptionRepository captionRepository;
    private final MeetingChatRepository chatRepository;
    private final SummaryRepository summaryRepository;
    private final SummaryProducer summaryProducer;
    private final CaptionDemandService captionDemandService;
    private final LiveKitService liveKitService;

    public void onMeetingEnded(Meeting meeting) {
        if (!meeting.isSummaryEnabled()) {
            return;
        }
        String code = meeting.getMeetingCode();

        // Stop pinning transcription on and clear the indicator (room is being torn down anyway).
        captionDemandService.releaseSummaryHold(code);
        liveKitService.setRoomSummaryActive(code, false);

        List<SummarySegment> segments = assembleTranscript(meeting);

        if (segments.isEmpty()) {
            summaryRepository.save(Summary.builder()
                    .meeting(meeting)
                    .status(SummaryStatus.FAILED)
                    .language(meeting.getSummaryLanguage())
                    .errorMessage("No transcript was captured for this meeting.")
                    .build());
            log.info("Summary skipped for meeting {}: empty transcript", code);
            return;
        }

        Summary summary = summaryRepository.save(Summary.builder()
                .meeting(meeting)
                .status(SummaryStatus.QUEUED)
                .language(meeting.getSummaryLanguage())
                .build());

        SummaryMessage message = SummaryMessage.builder()
                .summaryId(summary.getId())
                .meetingCode(code)
                .targetLanguage(meeting.getSummaryLanguage() != null ? meeting.getSummaryLanguage().name() : null)
                .segments(segments)
                .build();

        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                summaryProducer.sendSummaryRequest(message);
            }
        });
        log.info("Queued summary job for meeting {} (summaryId={}, {} segments)",
                code, summary.getId(), segments.size());
    }

    private List<SummarySegment> assembleTranscript(Meeting meeting) {
        OffsetDateTime base = meeting.getActualStartTime() != null
                ? meeting.getActualStartTime()
                : meeting.getCreatedAt();

        List<SummarySegment> segments = new ArrayList<>();

        for (Caption c : captionRepository.findByMeetingOrderBySpokenAtAsc(meeting)) {
            segments.add(SummarySegment.builder()
                    .offsetSeconds(offset(base, c.getSpokenAt()))
                    .speakerName(c.getSpeaker().getName())
                    .source(c.getSource() != null ? c.getSource().name() : null)
                    .languageCode(c.getSpokenLanguage() != null ? c.getSpokenLanguage().getCode() : null)
                    .text(c.getText())
                    .build());
        }

        for (MeetingChat m : chatRepository.findByMeetingOrderBySentAtAsc(meeting)) {
            segments.add(SummarySegment.builder()
                    .offsetSeconds(offset(base, m.getSentAt()))
                    .speakerName(m.getSenderName())
                    .source(SOURCE_CHAT)
                    .text(m.getMessage())
                    .build());
        }

        segments.sort(Comparator.comparingLong(SummarySegment::getOffsetSeconds));
        return segments;
    }

    private long offset(OffsetDateTime base, OffsetDateTime at) {
        if (base == null || at == null) {
            return 0;
        }
        return Math.max(Duration.between(base, at).getSeconds(), 0);
    }
}
