package com.ss.isharaback.service;

import com.ss.isharaback.dto.webrtc.*;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Service;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

@Service
@RequiredArgsConstructor
@Slf4j
public class WebRTCSignalingService {

    private final SimpMessagingTemplate messagingTemplate;
    private final MeetingService meetingService;

    // In-memory tracking for real-time WebRTC (participantId -> ParticipantInfo)
    private final Map<String, Map<String, ParticipantInfo>> activeMeetings = new ConcurrentHashMap<>();

    /**
     * Handle participant joining
     */
    public void handleJoin(String meetingCode, String participantId, String participantName, boolean isHost, Long userId) {
        log.info("Participant {} (user {}) joining meeting {}", participantId, userId, meetingCode);

        // ✅ Save to database
        meetingService.joinMeeting(meetingCode, userId);

        // Track in-memory for WebRTC
        activeMeetings.putIfAbsent(meetingCode, new ConcurrentHashMap<>());
        Map<String, ParticipantInfo> participants = activeMeetings.get(meetingCode);

        ParticipantInfo participantInfo = ParticipantInfo.builder()
                .participantId(participantId)
                .userId(userId)
                .participantName(participantName)
                .isHost(isHost)
                .audioMuted(false)
                .videoMuted(false)
                .joinedAt(System.currentTimeMillis())
                .build();

        participants.put(participantId, participantInfo);

        // Notify all participants
        SignalMessage message = SignalMessage.builder()
                .type(SignalType.PARTICIPANT_JOINED)
                .meetingCode(meetingCode)
                .senderId(participantId)
                .payload(participantInfo)
                .timestamp(System.currentTimeMillis())
                .build();

        sendToMeeting(meetingCode, message);
        sendExistingParticipants(meetingCode, participantId);
    }

    /**
     * Handle participant leaving
     */
    public void handleLeave(String meetingCode, String participantId, Long userId) {
        log.info("Participant {} (user {}) leaving meeting {}", participantId, userId, meetingCode);

        // ✅ Update database
        meetingService.leaveMeeting(meetingCode, userId);

        // Remove from in-memory
        Map<String, ParticipantInfo> participants = activeMeetings.get(meetingCode);
        if (participants != null) {
            participants.remove(participantId);

            if (participants.isEmpty()) {
                activeMeetings.remove(meetingCode);
                log.info("Meeting {} is now empty, cleaning up", meetingCode);
            } else {
                SignalMessage message = SignalMessage.builder()
                        .type(SignalType.PARTICIPANT_LEFT)
                        .meetingCode(meetingCode)
                        .senderId(participantId)
                        .timestamp(System.currentTimeMillis())
                        .build();

                sendToMeeting(meetingCode, message);
            }
        }
    }

    /**
     * Forward WebRTC offer
     */
    public void forwardOffer(String meetingCode, String senderId, String receiverId, WebRTCOffer offer) {
        log.debug("Forwarding offer from {} to {} in meeting {}", senderId, receiverId, meetingCode);

        SignalMessage message = SignalMessage.builder()
                .type(SignalType.OFFER)
                .meetingCode(meetingCode)
                .senderId(senderId)
                .receiverId(receiverId)
                .payload(offer)
                .timestamp(System.currentTimeMillis())
                .build();

        sendToParticipant(meetingCode, receiverId, message);
    }

    /**
     * Forward WebRTC answer
     */
    public void forwardAnswer(String meetingCode, String senderId, String receiverId, WebRTCAnswer answer) {
        log.debug("Forwarding answer from {} to {} in meeting {}", senderId, receiverId, meetingCode);

        SignalMessage message = SignalMessage.builder()
                .type(SignalType.ANSWER)
                .meetingCode(meetingCode)
                .senderId(senderId)
                .receiverId(receiverId)
                .payload(answer)
                .timestamp(System.currentTimeMillis())
                .build();

        sendToParticipant(meetingCode, receiverId, message);
    }

    /**
     * Forward ICE candidate
     */
    public void forwardIceCandidate(String meetingCode, String senderId, String receiverId, ICECandidate candidate) {
        log.debug("Forwarding ICE candidate from {} to {} in meeting {}", senderId, receiverId, meetingCode);

        SignalMessage message = SignalMessage.builder()
                .type(SignalType.ICE_CANDIDATE)
                .meetingCode(meetingCode)
                .senderId(senderId)
                .receiverId(receiverId)
                .payload(candidate)
                .timestamp(System.currentTimeMillis())
                .build();

        sendToParticipant(meetingCode, receiverId, message);
    }

    /**
     * Handle media state changes (mute/unmute)
     */
    public void handleMediaStateChange(String meetingCode, String participantId, SignalType type) {
        Map<String, ParticipantInfo> participants = activeMeetings.get(meetingCode);
        if (participants != null) {
            ParticipantInfo participant = participants.get(participantId);
            if (participant != null) {
                switch (type) {
                    case MUTE_AUDIO:
                        participant.setAudioMuted(true);
                        break;
                    case UNMUTE_AUDIO:
                        participant.setAudioMuted(false);
                        break;
                    case MUTE_VIDEO:
                        participant.setVideoMuted(true);
                        break;
                    case UNMUTE_VIDEO:
                        participant.setVideoMuted(false);
                        break;
                }

                // Notify all participants
                SignalMessage message = SignalMessage.builder()
                        .type(type)
                        .meetingCode(meetingCode)
                        .senderId(participantId)
                        .payload(participant)
                        .timestamp(System.currentTimeMillis())
                        .build();

                sendToMeeting(meetingCode, message);
            }
        }
    }

    /**
     * End meeting and notify all participants
     */
    public void endMeeting(String meetingCode) {
        Map<String, ParticipantInfo> participants = activeMeetings.remove(meetingCode);
        if (participants != null) {
            SignalMessage message = SignalMessage.builder()
                    .type(SignalType.ERROR)
                    .meetingCode(meetingCode)
                    .payload("Meeting ended by host")
                    .timestamp(System.currentTimeMillis())
                    .build();

            sendToMeeting(meetingCode, message);
        }
    }

    /**
     * Get all participants in a meeting
     */
    public List<ParticipantInfo> getParticipants(String meetingCode) {
        Map<String, ParticipantInfo> participants = activeMeetings.get(meetingCode);
        return participants != null ? new ArrayList<>(participants.values()) : new ArrayList<>();
    }

    /**
     * Send existing participants to new joiner
     */
    private void sendExistingParticipants(String meetingCode, String newParticipantId) {
        List<ParticipantInfo> existingParticipants = getParticipants(meetingCode);

        // Remove the new participant from the list
        existingParticipants.removeIf(p -> p.getParticipantId().equals(newParticipantId));

        SignalMessage message = SignalMessage.builder()
                .type(SignalType.JOIN)
                .meetingCode(meetingCode)
                .payload(existingParticipants)
                .timestamp(System.currentTimeMillis())
                .build();

        sendToParticipant(meetingCode, newParticipantId, message);
    }

    /**
     * Send message to all participants in a meeting
     */
    private void sendToMeeting(String meetingCode, SignalMessage message) {
        messagingTemplate.convertAndSend("/topic/meeting/" + meetingCode, message);
    }

    /**
     * Send message to specific participant
     */
    private void sendToParticipant(String meetingCode, String participantId, SignalMessage message) {
        messagingTemplate.convertAndSend("/queue/meeting/" + meetingCode + "/" + participantId, message);
    }
}