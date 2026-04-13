import React from "react";
import styles from "./MeetingControlBar.module.css";
import {
  MIC_ON_SVG,
  MIC_OFF_SVG,
  CAM_ON_SVG,
  CAM_OFF_SVG,
  Share_Screen_SVG,
  Raise_Hand_SVG,
  Reactions_SVG,
  CaptionsIcon,
  SettingsIcon,
  MoreOptionsIcon,
  Participants_SVG,
  Chat_SVG,
  EndCallIcon,
} from "../MeetingIcons";

interface MeetingControlBarProps {
  time: string;
  meetingCode: string;
  isMicOn: boolean;
  toggleMic: () => void;
  isCamOn: boolean;
  toggleCam: () => void;
  isScreenSharing: boolean;
  toggleScreenShare: () => void;
  isHandRaised: boolean;
  setIsHandRaised: (v: boolean) => void;
  isReactionsOpen: boolean;
  setIsReactionsOpen: (v: boolean) => void;
  isCaptionsOpen: boolean;
  setIsCaptionsOpen: (v: boolean) => void;
  isSettingsOpen: boolean;
  setIsSettingsOpen: (v: boolean) => void;
  isMenuOpen: boolean;
  toggleMenu: (e: React.MouseEvent) => void;
  closeMenu: () => void;
  isParticipantsOpen: boolean;
  toggleParticipants: () => void;
  isChatOpen: boolean;
  toggleChat: () => void;
  endMeeting: () => void;
  leaveMeeting: () => void;
  isHost: boolean;

  moreOptionsWrapperRef: React.RefObject<HTMLDivElement | null>;
  moreOptionsButtonRef: React.RefObject<HTMLButtonElement | null>;
  moreMenuRef: React.RefObject<HTMLDivElement | null>;

  // NEW: Props for Reactions
  reactionsWrapperRef: React.RefObject<HTMLDivElement | null>;
  onSendReaction: (emoji: string) => void;
}

export default function MeetingControlBar({
  time,
  meetingCode,
  isMicOn,
  toggleMic,
  isCamOn,
  toggleCam,
  isScreenSharing,
  toggleScreenShare,
  isHandRaised,
  setIsHandRaised,
  isReactionsOpen,
  setIsReactionsOpen,
  isCaptionsOpen,
  setIsCaptionsOpen,
  isSettingsOpen,
  setIsSettingsOpen,
  isMenuOpen,
  toggleMenu,
  closeMenu,
  isParticipantsOpen,
  toggleParticipants,
  isChatOpen,
  toggleChat,
  endMeeting,
  leaveMeeting,
  isHost,
  moreOptionsWrapperRef,
  moreOptionsButtonRef,
  moreMenuRef,
  reactionsWrapperRef,
  onSendReaction,
}: MeetingControlBarProps) {
  // Available Emojis
  const emojis = ["👍", "❤️", "😂", "👏", "🎉", "😮"];

  return (
    <div className={styles["control-bar"]}>
      <div className={styles["meeting-info"]}>
        <span id="clock">{time}</span>
        <span className={styles["divider"]}>|</span> {meetingCode}
      </div>

      <div className={styles["controls-center"]}>
        {/* MIC */}
        <button
          className={`${styles["btn-icon"]} ${
            isMicOn ? `${styles.enabled} ${styles.clicked}` : styles.disabled
          }`}
          data-tooltip={isMicOn ? "Mute" : "Unmute"}
          onClick={toggleMic}
        >
          {isMicOn ? MIC_ON_SVG : MIC_OFF_SVG}
        </button>

        {/* CAMERA */}
        <button
          className={`${styles["btn-icon"]} ${
            isCamOn ? `${styles.enabled} ${styles.clicked}` : styles.disabled
          }`}
          data-tooltip={isCamOn ? "Close Camera" : "Open Camera"}
          onClick={toggleCam}
        >
          {isCamOn ? CAM_ON_SVG : CAM_OFF_SVG}
        </button>

        {/* SHARE SCREEN */}
        <button
          className={`${styles["btn-icon"]} ${styles["share-screen"]} ${styles["desktop-only"]} ${
            isScreenSharing && styles.clicked
          }`}
          data-tooltip={isScreenSharing ? "Stop Sharing" : "Share Screen"}
          onClick={toggleScreenShare}
        >
          {Share_Screen_SVG}
        </button>

        {/* RAISE HAND */}
        <button
          className={`${styles["btn-icon"]} ${isHandRaised && styles.clicked}`}
          onClick={() => setIsHandRaised(!isHandRaised)}
          data-tooltip="Raise Hand"
        >
          {Raise_Hand_SVG}
        </button>

        {/* REACTIONS (Wrapped for popup) */}
        <div className={styles["reactions-wrapper"]} ref={reactionsWrapperRef}>
          <button
            className={`${styles["btn-icon"]} ${styles["desktop-only"]} ${
              isReactionsOpen && styles.clicked
            }`}
            data-tooltip="Reactions"
            onClick={() => setIsReactionsOpen(!isReactionsOpen)}
          >
            {Reactions_SVG}
          </button>

          {/* Reactions Popup Menu */}
          {isReactionsOpen && (
            <div className={styles["reactions-menu"]}>
              {emojis.map((emoji) => (
                <button
                  key={emoji}
                  className={styles["emoji-btn"]}
                  onClick={() => onSendReaction(emoji)}
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className={styles["separator"]} />

        {/* CAPTIONS */}
        <button
          className={`${styles["btn-icon"]} ${isCaptionsOpen && styles.clicked}`}
          onClick={() => setIsCaptionsOpen(!isCaptionsOpen)}
          data-tooltip="Captions"
        >
          {CaptionsIcon}
        </button>

        {/* SETTINGS */}
        <button
          className={`${styles["btn-icon"]} ${styles["desktop-only"]} ${
            isSettingsOpen && styles.clicked
          }`}
          data-tooltip="Settings"
          onClick={() => setIsSettingsOpen(!isSettingsOpen)}
        >
          {SettingsIcon}
        </button>

        <div className={styles["separator"]} />

        {/* MORE OPTIONS MENU */}
        {/* ... existing code ... */}

        {/* MORE OPTIONS MENU */}
        <div
          className={styles["more-options-wrapper"]}
          ref={moreOptionsWrapperRef}
        >
          <button
            className={`${styles["btn-icon"]} ${styles["more-options"]}`}
            data-tooltip="More Options"
            aria-expanded={isMenuOpen}
            onClick={toggleMenu}
            ref={moreOptionsButtonRef}
          >
            {MoreOptionsIcon}
          </button>

          <div
            className={`${styles["more-menu-popup"]} ${
              !isMenuOpen && styles.hidden
            }`}
            id="moreMenu"
            ref={moreMenuRef}
            aria-hidden={!isMenuOpen}
          >
            {/* 1. Share Screen (Standard Item) */}
            <button
              className={`${styles["menu-item"]} ${styles["width-600"]}`}
              onClick={() => {
                toggleScreenShare();
                closeMenu();
              }}
            >
              {Share_Screen_SVG}
              <span>Share Screen</span>
            </button>

            {/* 2. REACTIONS (Mobile Logic) */}
            {/* If reactions are open, show the EMOJI GRID inside the menu */}
            {isReactionsOpen ? (
              <div className={styles["mobile-reactions-grid"]}>
                {emojis.map((emoji) => (
                  <button
                    key={emoji}
                    className={styles["emoji-btn"]}
                    onClick={() => {
                      onSendReaction(emoji);
                      closeMenu(); // Close the entire menu after clicking
                    }}
                  >
                    {emoji}
                  </button>
                ))}
                {/* Back button to close reactions view */}
                <button
                  className={styles["menu-item-back"]}
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsReactionsOpen(false);
                  }}
                >
                  <i className="fa-solid fa-arrow-left"></i> Back
                </button>
              </div>
            ) : (
              /* If closed, show the standard button to OPEN them */
              <button
                className={`${styles["menu-item"]} ${styles["width-600"]}`}
                onClick={(e) => {
                  e.stopPropagation(); // Prevent menu close
                  setIsReactionsOpen(true);
                }}
              >
                {Reactions_SVG}
                <span>Reactions</span>
                <i
                  className="fa-solid fa-chevron-right"
                  style={{ marginLeft: "auto", fontSize: "12px" }}
                ></i>
              </button>
            )}

            <div
              className={`${styles["hr-separator"]} ${styles["width-600"]}`}
            ></div>

            {/* ... Rest of menu items (Participants, Chat, Settings) ... */}
            <button
              className={`${styles["menu-item"]} ${
                isParticipantsOpen && styles.clicked
              }`}
              onClick={() => {
                toggleParticipants();
                closeMenu();
              }}
            >
              {Participants_SVG}
              <span>Participants</span>
            </button>

            <button
              className={`${styles["menu-item"]} ${
                isChatOpen && styles.clicked
              }`}
              onClick={() => {
                toggleChat();
                closeMenu();
              }}
            >
              {Chat_SVG}
              <span>Chat</span>
            </button>

            <div
              className={`${styles["hr-separator"]} ${styles["width-600"]}`}
            ></div>

            <button
              className={`${styles["menu-item"]} ${styles["width-600"]}`}
              onClick={() => {
                setIsSettingsOpen(!isSettingsOpen);
                closeMenu();
              }}
            >
              {SettingsIcon}
              <span>Settings</span>
            </button>
          </div>
        </div>

        {/* END CALL */}
        {isHost ? (
          <button
            className={`${styles["btn-icon"]} ${styles["btn-end"]}`}
            data-tooltip="End Meeting"
            onClick={endMeeting}
          >
            {EndCallIcon}
          </button>
        ) : (
          <button
            className={`${styles["btn-icon"]} ${styles["btn-end"]}`}
            style={{ backgroundColor: '#eb5757', color: 'white' }}
            data-tooltip="Leave Meeting"
            onClick={leaveMeeting}
          >
            {EndCallIcon}
          </button>
        )}
      </div>

      <div className={styles["controls-right"]}>
        <button
          className={`${styles["btn-icon"]} ${
            isParticipantsOpen ? styles.clicked : ""
          }`}
          data-tooltip="Participants"
          onClick={() => toggleParticipants()}
        >
          {Participants_SVG}
        </button>

        <button
          className={`${styles["btn-icon"]} ${
            isChatOpen ? styles.clicked : ""
          }`}
          id="chatBtn"
          data-tooltip="Chat"
          onClick={() => toggleChat()}
        >
          {Chat_SVG}
        </button>
      </div>
    </div>
  );
}
