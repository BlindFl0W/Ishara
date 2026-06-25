package com.ss.isharaback.service.meeting;

import com.ss.isharaback.dto.meeting.signal.ChatMessageResponse;
import com.ss.isharaback.mapper.MeetingMapper;
import com.ss.isharaback.model.Meeting;
import com.ss.isharaback.model.MeetingChat;
import com.ss.isharaback.model.User;
import com.ss.isharaback.repository.MeetingChatRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/**
 * Meeting chat: persisting real-time messages and reading chat history.
 * Split out of the former {@code MeetingService} god class.
 */
@Service
@RequiredArgsConstructor
@Slf4j
@Transactional
public class MeetingChatService {

    private final MeetingChatRepository chatRepository;
    private final MeetingMapper meetingMapper;
    private final MeetingAccess access;

    /** Persist a chat message in real-time. */
    public MeetingChat saveChatMessage(String meetingCode, Long userId, String message) {
        Meeting meeting = access.getMeetingByCode(meetingCode);
        access.validateMeetingActive(meeting);

        User sender = access.getUserById(userId);

        MeetingChat chat = MeetingChat.builder()
                .meeting(meeting)
                .sender(sender)
                .senderName(sender.getName())
                .message(message)
                .build();

        return chatRepository.save(chat);
    }

    /** Returns ordered chat history for a meeting. */
    @Transactional(readOnly = true)
    public List<ChatMessageResponse> getMeetingChatHistory(String meetingCode) {
        Meeting meeting = access.getMeetingByCode(meetingCode);
        List<MeetingChat> chats = chatRepository.findByMeetingOrderBySentAtAsc(meeting);
        return meetingMapper.toChatMessageResponseList(chats);
    }
}
