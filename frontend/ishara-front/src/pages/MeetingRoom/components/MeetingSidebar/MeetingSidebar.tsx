import React from "react";
import styles from "./MeetingSidebar.module.css";
import { Close_ICON, Send_MSG_SVG } from "../MeetingIcons";

export type Message = {
  id: number;
  author: string;
  text: string;
  time: string;
};

interface MeetingSidebarProps {
  isParticipantsOpen: boolean;
  closeParticipants: () => void;
  isChatOpen: boolean;
  closeChat: () => void;

  // Data for Participants List
  displayName: string;
  isMicOn: boolean;
  isCamOn: boolean;

  // Data for Chat
  messages: Message[];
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
  displayName,
  isMicOn,
  isCamOn,
  messages,
  chatInput,
  setChatInput,
  sendMessage,
  messagesListRef,
}: MeetingSidebarProps) {
  return (
    <>
      {/* --- PARTICIPANTS SIDEBAR --- */}
      <aside
        className={`${styles.sidebar} ${isParticipantsOpen && styles.open}`}
      >
        <div className={styles["sidebar-header"]}>
          <h2>Participants (4)</h2>

          <button
            className={styles["btn-close-sidebar"]}
            onClick={closeParticipants}
          >
            {Close_ICON}
          </button>
        </div>

        <div className={styles["participants-list"]}>
          {/* Participant 1 */}
          <div className={styles["participant-container"]}>
            <div className={styles["participant-item"]}>
              <div className={styles["avatar"]}>A</div>
              <div className={styles["p-info"]}>
                <span className={styles["p-name"]}>Ahmed Badr (Host)</span>
                <span className={styles["p-status"]}>Meeting Host</span>
              </div>
            </div>
            <div className={styles["p-icons"]}>
              <i className="fa-solid fa-microphone"></i>
              <i className="fa-solid fa-video"></i>
            </div>
          </div>

          {/* Participant 2 */}
          <div className={styles["participant-container"]}>
            <div className={styles["participant-item"]}>
              <div
                className={styles["avatar"]}
                style={{ backgroundColor: "#eab308" }}
              >
                S
              </div>
              <div className={styles["p-info"]}>
                <span className={styles["p-name"]}>Sarah Doe</span>
              </div>
            </div>
            <div className={styles["p-icons"]}>
              <i className="fa-solid fa-microphone-slash text-red"></i>
              <i className="fa-solid fa-video"></i>
            </div>
          </div>

          {/* Participant 3 */}
          <div className={styles["participant-container"]}>
            <div className={styles["participant-item"]}>
              <div className={styles["avatar"]}>A</div>
              <div className={styles["p-info"]}>
                <span className={styles["p-name"]}>Ahmed Omar</span>
              </div>
            </div>
            <div className={styles["p-icons"]}>
              <i className="fa-solid fa-microphone"></i>
              <i className="fa-solid fa-video-slash text-red"></i>
            </div>
          </div>

          {/* Participant 4 (You) */}
          <div className={styles["participant-container"]}>
            <div className={styles["participant-item"]}>
              <div className={`${styles.avatar} ${styles["local-avatar"]}`}>
                {displayName.charAt(0).toUpperCase()}{" "}
              </div>
              <div className={styles["p-info"]}>
                <span className={styles["p-name"]}>{displayName} (YOU)</span>
              </div>
            </div>
            <div className={styles["p-icons"]}>
              <i
                className={`fa-solid ${isMicOn ? "fa-microphone" : "fa-microphone-slash text-red"}`}
              ></i>
              <i
                className={`fa-solid ${isCamOn ? "fa-video" : "fa-video-slash text-red"}`}
              ></i>
            </div>
          </div>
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
          <div className={styles["message-group"]}>
            <div className={styles["msg-meta"]}>
              <span>Ahmed Omar</span>
              <span className={styles["time"]}>10:10 AM</span>
            </div>
            <div className={`${styles["msg-bubble"]} ${styles.incoming}`}>
              Lorem ipsum dolor sit amet consectetur.
            </div>
          </div>
          {messages.map((msg) => (
            <div key={msg.id} className={styles["message-group"]}>
              <div className={styles["msg-meta"]}>
                <span>{msg.author}</span>
                <span className={styles["time"]}>{msg.time}</span>
              </div>
              <div className={`${styles["msg-bubble"]} ${styles.outgoing}`}>
                {msg.text}
              </div>
            </div>
          ))}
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
