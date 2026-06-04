import React from "react";
import { type LocalParticipant, type RemoteParticipant } from 'livekit-client';
import styles from "./MeetingSidebar.module.css";
import { Close_ICON, Send_MSG_SVG } from "../MeetingIcons";
import { parseMetadata } from '../../../../hooks/useLiveKitRoom';

import type { ChatMessageResponse, MeetingParticipantResponse } from '../../../../types/meeting.types';

interface MeetingSidebarProps {
  isParticipantsOpen: boolean;
  closeParticipants: () => void;
  isChatOpen: boolean;
  closeChat: () => void;

  // Data for Participants List
  currentUserId: number | null;
  participants: MeetingParticipantResponse[];
  /** LiveKit local participant — for live media state */
  localParticipant: LocalParticipant | null;
  /** LiveKit remote participants — for live media state */
  remoteParticipants: RemoteParticipant[];

  // Data for Chat
  messages: ChatMessageResponse[];
  chatInput: string;
  setChatInput: (val: string) => void;
  sendMessage: () => void;
  messagesListRef: React.RefObject<HTMLDivElement | null>;
}

export default function MeetingSidebar({
  isParticipantsOpen,
  closeParticipants,
  isChatOpen,
  closeChat,
  currentUserId,
  participants,
  localParticipant,
  remoteParticipants,
  messages,
  chatInput,
  setChatInput,
  sendMessage,
  messagesListRef,
}: MeetingSidebarProps) {

  // Helper: find the LiveKit participant object for a DB participant's user ID
  const findLkParticipant = (userId: number) => {
    if (localParticipant && Number(localParticipant.identity) === userId) {
      return localParticipant;
    }
    return remoteParticipants.find(rp => Number(rp.identity) === userId);
  };

  return (
    <>
      {/* --- PARTICIPANTS SIDEBAR --- */}
      <aside
        className={`${styles.sidebar} ${isParticipantsOpen && styles.open}`}
      >
        <div className={styles["sidebar-header"]}>
          <h2>Participants ({participants.length})</h2>

          <button
            className={styles["btn-close-sidebar"]}
            onClick={closeParticipants}
          >
            {Close_ICON}
          </button>
        </div>

        <div className={styles["participants-list"]}>
          {participants.map((p) => {
            const isMe = currentUserId === p.user.id;
            const lkp = findLkParticipant(p.user.id);

            // Prefer LiveKit's live state; fall back to DB snapshot
            const audioOn = lkp ? lkp.isMicrophoneEnabled : p.audioEnabled;
            const videoOn = lkp ? lkp.isCameraEnabled : p.videoEnabled;
            const handRaised = lkp
              ? parseMetadata(lkp.metadata).handRaised ?? false
              : p.handRaised;

            return (
              <div key={p.participantId} className={styles["participant-container"]}>
                <div className={styles["participant-item"]}>
                  <div className={`${styles.avatar} ${isMe ? styles["local-avatar"] : ""}`}>
                    {p.user.username.charAt(0).toUpperCase()}
                  </div>
                  <div className={styles["p-info"]}>
                    <span className={styles["p-name"]}>
                      {p.user.username} {isMe ? '(YOU)' : ''}
                    </span>
                    {p.role === 'HOST' && <span className={styles["p-status"]}>Meeting Host</span>}
                  </div>
                </div>
                <div className={styles["p-icons"]}>
                  {handRaised && <i className="fa-solid fa-hand text-blue" style={{marginRight: '8px', color: '#3b82f6'}}></i>}
                  <i className={`fa-solid ${audioOn ? "fa-microphone" : "fa-microphone-slash"} ${!audioOn ? 'text-red' : ''}`}></i>
                  <i className={`fa-solid ${videoOn ? "fa-video" : "fa-video-slash"} ${!videoOn ? 'text-red' : ''}`}></i>
                </div>
              </div>
            );
          })}
        </div>
      </aside>

      {/* --- CHAT SIDEBAR --- */}
      <aside className={`${styles.sidebar} ${isChatOpen && styles.open}`}>
        <div className={styles["sidebar-header"]}>
          <h2>In-call Messages</h2>
          <button className={styles["btn-close-sidebar"]} onClick={closeChat}>
            {Close_ICON}
          </button>
        </div>

        <div className={styles["messages-list"]} ref={messagesListRef}>
          {messages.map((msg) => {
            const isMe = currentUserId === msg.senderId;
            const timeStr = new Date(msg.sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            return (
              <div key={msg.id} className={styles["message-group"]}>
                <div className={styles["msg-meta"]}>
                  <span>{isMe ? 'You' : msg.senderName}</span>
                  <span className={styles["time"]}>{timeStr}</span>
                </div>
                <div className={`${styles["msg-bubble"]} ${isMe ? styles.outgoing : styles.incoming}`}>
                  {msg.message}
                </div>
              </div>
            );
          })}
        </div>

        <div className={styles["input-area"]}>
          <div className={styles["input-wrapper"]}>
            <input
              type="text"
              placeholder="Type message here..."
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && chatInput.trim()) {
                  sendMessage();
                }
              }}
            />

            <button
              className={styles["btn-send"]}
              onClick={sendMessage}
              disabled={!chatInput.trim()}
            >
              {Send_MSG_SVG}
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
