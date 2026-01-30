package com.ss.isharaback.controller;

import com.ss.isharaback.dto.webrtc.*;
import com.ss.isharaback.service.WebRTCSignalingService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.stereotype.Controller;

@Controller
@RequiredArgsConstructor
@Slf4j
public class WebRTCSignalingController {

    private final WebRTCSignalingService signalingService;

    @MessageMapping("/meeting/{meetingCode}/join")
    public void handleJoin(
            @DestinationVariable String meetingCode,
            @Payload JoinMeetingMessage message
    ) {
        log.info("Join request: user {} in meeting {}", message.getUserId(), meetingCode);
        signalingService.handleJoin(
                meetingCode,
                message.getParticipantId(),
                message.getParticipantName(),
                message.isHost(),
                message.getUserId()
        );
    }

    @MessageMapping("/meeting/{meetingCode}/leave")
    public void handleLeave(
            @DestinationVariable String meetingCode,
            @Payload LeaveMeetingMessage message
    ) {
        log.info("Leave request: user {} from meeting {}", message.getUserId(), meetingCode);
        signalingService.handleLeave(
                meetingCode,
                message.getParticipantId(),
                message.getUserId()
        );
    }

    @MessageMapping("/meeting/{meetingCode}/offer")
    public void handleOffer(
            @DestinationVariable String meetingCode,
            @Payload SignalMessage message
    ) {
        log.debug("Offer received in meeting: {}", meetingCode);
        WebRTCOffer offer = (WebRTCOffer) message.getPayload();
        signalingService.forwardOffer(
                meetingCode,
                message.getSenderId(),
                message.getReceiverId(),
                offer
        );
    }

    @MessageMapping("/meeting/{meetingCode}/answer")
    public void handleAnswer(
            @DestinationVariable String meetingCode,
            @Payload SignalMessage message
    ) {
        log.debug("Answer received in meeting: {}", meetingCode);
        WebRTCAnswer answer = (WebRTCAnswer) message.getPayload();
        signalingService.forwardAnswer(
                meetingCode,
                message.getSenderId(),
                message.getReceiverId(),
                answer
        );
    }

    @MessageMapping("/meeting/{meetingCode}/ice-candidate")
    public void handleIceCandidate(
            @DestinationVariable String meetingCode,
            @Payload SignalMessage message
    ) {
        log.debug("ICE candidate received in meeting: {}", meetingCode);
        ICECandidate candidate = (ICECandidate) message.getPayload();
        signalingService.forwardIceCandidate(
                meetingCode,
                message.getSenderId(),
                message.getReceiverId(),
                candidate
        );
    }

    @MessageMapping("/meeting/{meetingCode}/media-state")
    public void handleMediaState(
            @DestinationVariable String meetingCode,
            @Payload SignalMessage message
    ) {
        log.debug("Media state change in meeting: {}", meetingCode);
        signalingService.handleMediaStateChange(
                meetingCode,
                message.getSenderId(),
                message.getType()
        );
    }
}

