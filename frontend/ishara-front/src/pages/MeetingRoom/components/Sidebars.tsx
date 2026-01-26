import { useRef, useEffect } from "react";

interface SidebarsProps {
  activeSidebar: "chat" | "participants" | "none";
  onClose: () => void;
  userName: string;
}

export default function Sidebars({
  activeSidebar,
  onClose,
  userName,
}: SidebarsProps) {
  const chatInputRef = useRef<HTMLInputElement>(null);
  const messagesListRef = useRef<HTMLDivElement>(null);

  // Auto scroll chat
  useEffect(() => {
    if (activeSidebar === "chat" && messagesListRef.current) {
      messagesListRef.current.scrollTop = messagesListRef.current.scrollHeight;
    }
  }, [activeSidebar]);

  const handleSendMessage = () => {
    if (chatInputRef.current && chatInputRef.current.value.trim() !== "") {
      // In a real app, you'd add this to state.
      // For static demo, we just clear the input.
      chatInputRef.current.value = "";
    }
  };

  return (
    <>
      {/* --- Participants Sidebar --- */}
      <aside
        className={`sidebar ${activeSidebar === "participants" ? "open" : ""}`}
        id="participantsSidebar"
      >
        <div className="sidebar-header">
          <h2>Participants (4)</h2>
          <button className="btn-close-sidebar" onClick={onClose}>
            <svg
              width="20"
              height="20"
              viewBox="0 0 20 20"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M15 5L5 15"
                stroke="currentColor"
                strokeWidth="1.66667"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M5 5L15 15"
                stroke="currentColor"
                strokeWidth="1.66667"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>

        <div className="participants-list">
          {/* Participant 1 */}
          <div className="participant-container">
            <div className="participant-item">
              <div className="avatar">A</div>
              <div className="p-info">
                <span className="p-name">Ahmed Badr (Host)</span>
                <span className="p-status">Meeting Host</span>
              </div>
            </div>
            <div className="p-icons">
              <i className="fa-solid fa-microphone"></i>
              <i className="fa-solid fa-video"></i>
            </div>
          </div>

          {/* Participant 2 */}
          <div className="participant-container">
            <div className="participant-item">
              <div className="avatar" style={{ backgroundColor: "#eab308" }}>
                S
              </div>
              <div className="p-info">
                <span className="p-name">Sarah Doe</span>
              </div>
            </div>
            <div className="p-icons">
              <i className="fa-solid fa-microphone-slash text-red"></i>
              <i className="fa-solid fa-video"></i>
            </div>
          </div>

          {/* Participant 3 */}
          <div className="participant-container">
            <div className="participant-item">
              <div className="avatar">A</div>
              <div className="p-info">
                <span className="p-name">Ahmed Omar</span>
              </div>
            </div>
            <div className="p-icons">
              <i className="fa-solid fa-microphone"></i>
              <i className="fa-solid fa-video-slash text-red"></i>
            </div>
          </div>

          {/* Participant 4 (You) */}
          <div className="participant-container">
            <div className="participant-item">
              <div className="avatar local-avatar">
                {userName.charAt(0).toUpperCase()}
              </div>
              <div className="p-info">
                <span className="p-name">You</span>
              </div>
            </div>
            <div className="p-icons">
              <i className="fa-solid fa-microphone"></i>
              <i className="fa-solid fa-video"></i>
            </div>
          </div>
        </div>
      </aside>

      {/* --- Chat Sidebar --- */}
      <aside
        className={`sidebar ${activeSidebar === "chat" ? "open" : ""}`}
        id="chatSidebar"
      >
        <div className="sidebar-header">
          <h2>In-call Messages</h2>
          <button className="btn-close-sidebar" onClick={onClose}>
            <svg
              width="20"
              height="20"
              viewBox="0 0 20 20"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M15 5L5 15"
                stroke="currentColor"
                strokeWidth="1.66667"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M5 5L15 15"
                stroke="currentColor"
                strokeWidth="1.66667"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>

        <div className="messages-list" id="messagesList" ref={messagesListRef}>
          <div className="message-group">
            <div className="msg-meta">
              <span>Ahmed Omar</span>
              <span className="time">10:10 AM</span>
            </div>
            <div className="msg-bubble incoming">
              Lorem ipsum dolor sit amet consectetur.
            </div>
          </div>
          <div className="message-group">
            <div className="msg-meta">
              <span>Ahmed Omar</span>
              <span className="time">10:10 AM</span>
            </div>
            <div className="msg-bubble incoming">
              Lorem ipsum dolor sit amet consectetur adipisicing elit.
            </div>
          </div>
          <div className="message-group">
            <div className="msg-meta">
              <span>You</span>
              <span className="time">10:10 AM</span>
            </div>
            <div className="msg-bubble outgoing">
              Lorem ipsum dolor sit amet consectetur.
            </div>
          </div>
        </div>

        <div className="input-area">
          <div className="input-wrapper">
            <input
              type="text"
              placeholder="Type message here..."
              id="chatInput"
              ref={chatInputRef}
              onKeyPress={(e) => e.key === "Enter" && handleSendMessage()}
            />
            <button
              className="btn-send"
              id="sendBtn"
              onClick={handleSendMessage}
            >
              <svg
                width="22"
                height="22"
                viewBox="0 0 22 22"
                fill="currentColor"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M13.035 19.8279C11.9533 19.8279 10.4225 19.067 9.21247 15.4279L8.55247 13.4479L6.57247 12.7879C2.94247 11.5779 2.18164 10.047 2.18164 8.96537C2.18164 7.89287 2.94247 6.35287 6.57247 5.1337L14.355 2.53954C16.2983 1.8887 17.9208 2.0812 18.92 3.0712C19.9191 4.0612 20.1116 5.69287 19.4608 7.6362L16.8666 15.4187C15.6475 19.067 14.1166 19.8279 13.035 19.8279ZM7.00331 6.44454C4.45497 7.29704 3.54747 8.30537 3.54747 8.96537C3.54747 9.62537 4.45497 10.6337 7.00331 11.477L9.31331 12.247C9.51497 12.3112 9.67997 12.4762 9.74414 12.6779L10.5141 14.9879C11.3575 17.5362 12.375 18.4437 13.035 18.4437C13.695 18.4437 14.7033 17.5362 15.5558 14.9879L18.15 7.20537C18.6175 5.7937 18.535 4.6387 17.9391 4.04287C17.3433 3.44704 16.1883 3.3737 14.7858 3.8412L7.00331 6.44454Z"
                  fill="currentColor"
                />
                <path
                  d="M9.26773 13.1997C9.09356 13.1997 8.91939 13.1355 8.78189 12.998C8.51606 12.7322 8.51606 12.2922 8.78189 12.0263L12.0636 8.73551C12.3294 8.46967 12.7694 8.46967 13.0352 8.73551C13.3011 9.00134 13.3011 9.44134 13.0352 9.70717L9.75356 12.998C9.62523 13.1355 9.44189 13.1997 9.26773 13.1997Z"
                  fill="currentColor"
                />
              </svg>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}