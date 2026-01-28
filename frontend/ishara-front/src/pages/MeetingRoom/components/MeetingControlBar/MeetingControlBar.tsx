import React from "react";
import { Link } from "react-router-dom";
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
  isMicOn: boolean;
  toggleMic: () => void;
  isCamOn: boolean;
  toggleCam: () => void;
  isShareOpen: boolean;
  setIsShareOpen: (v: boolean) => void;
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

  // Refs for the popup menu click-outside logic
  moreOptionsWrapperRef: React.RefObject<HTMLDivElement | null>;
  moreOptionsButtonRef: React.RefObject<HTMLButtonElement | null>;
  moreMenuRef: React.RefObject<HTMLDivElement | null>;
}

export default function MeetingControlBar({
  time,
  isMicOn,
  toggleMic,
  isCamOn,
  toggleCam,
  isShareOpen,
  setIsShareOpen,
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
  moreOptionsWrapperRef,
  moreOptionsButtonRef,
  moreMenuRef,
}: MeetingControlBarProps) {
  return (
    <div className={styles["control-bar"]}>
      <div className={styles["meeting-info"]}>
        <span id="clock">{time}</span>
        <span className={styles["divider"]}>|</span> abc-defg-hij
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
            isShareOpen && styles.clicked
          }`}
          data-tooltip="Share Screen" /* Add Tooltip if missing */
          onClick={() => setIsShareOpen(!isShareOpen)}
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

        {/* REACTIONS */}
        <button
          className={`${styles["btn-icon"]} ${styles["desktop-only"]} ${isReactionsOpen && styles.clicked}`}
          data-tooltip="Reactions"
          onClick={() => setIsReactionsOpen(!isReactionsOpen)}
        >
          {Reactions_SVG}
        </button>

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
          className={`${styles["btn-icon"]} ${styles["desktop-only"]} ${isSettingsOpen && styles.clicked}`}
          data-tooltip="Settings"
          onClick={() => setIsSettingsOpen(!isSettingsOpen)}
        >
          {SettingsIcon}
        </button>

        <div className={styles["separator"]} />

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
            className={`${styles["more-menu-popup"]} ${!isMenuOpen && styles.hidden}`}
            id="moreMenu"
            ref={moreMenuRef}
            aria-hidden={!isMenuOpen}
          >
            <button
              className={`${styles["menu-item"]} ${styles["width-600"]}`}
              onClick={() => {
                setIsShareOpen(!isShareOpen);
                closeMenu();
              }}
            >
              {Share_Screen_SVG}
              <span>Share Screen</span>
            </button>

            <button
              className={`${styles["menu-item"]} ${styles["width-600"]}`}
              onClick={() => {
                setIsReactionsOpen(!isReactionsOpen);
                closeMenu();
              }}
            >
              {Reactions_SVG}
              <span>Reactions</span>
            </button>

            <div
              className={`${styles["hr-separator"]} ${styles["width-600"]}`}
            ></div>

            <button
              className={`${styles["menu-item"]} ${isParticipantsOpen && styles.clicked}`}
              onClick={() => {
                toggleParticipants();
                closeMenu();
              }}
            >
              {Participants_SVG}
              <span>Participants</span>
            </button>

            <button
              className={`${styles["menu-item"]} ${isChatOpen && styles.clicked}`}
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

        {/* Find the <a> tag at the bottom of controls-center and replace it with this: */}

        <Link
          to="/dashboard" /* or "/" */
          className={`${styles["btn-icon"]} ${styles["btn-end"]}`}
          data-tooltip="End Call"
        >
          {EndCallIcon}
        </Link>
      </div>
      <div className={styles["controls-right"]}>
        <button
          className={`${styles["btn-icon"]} ${isParticipantsOpen ? styles.clicked : ""}`}
          data-tooltip="Participants"
          onClick={() => toggleParticipants()}
        >
          {Participants_SVG}
        </button>

        <button
          className={`${styles["btn-icon"]} ${isChatOpen ? styles.clicked : ""}`}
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
