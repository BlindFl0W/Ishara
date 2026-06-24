import React from "react";
import styles from "./MeetingControlBar.module.css";
import DeviceSelectMenu from "../DeviceSelectMenu/DeviceSelectMenu";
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
  HostControls_SVG,
  EndCallIcon,
} from "../MeetingIcons";

interface MeetingControlBarProps {
  meetingCode: string;
  isMicOn: boolean;
  toggleMic: () => void;
  isMicLocked?: boolean;
  isCamOn: boolean;
  toggleCam: () => void;
  isCamLocked?: boolean;
  isScreenSharing: boolean;
  toggleScreenShare: () => void;
  canShareScreen?: boolean;
  canReact?: boolean;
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
  isHostControlsOpen: boolean;
  toggleHostControls: () => void;
  chatEnabled?: boolean;
  endMeeting: () => void;
  leaveMeeting: () => void;
  isHost: boolean;
  /** True while sign-keypoint publishing is active; drives the button active state. */
  isSigningActive?: boolean;
  /** True when MediaPipe Holistic is fully loaded and initialized. */
  isSigningReady?: boolean;
  /** Toggle sign-keypoint publishing on/off (replaces the old no-op onRequestSigning). */
  onToggleSigning?: () => void;

  moreOptionsWrapperRef: React.RefObject<HTMLDivElement | null>;
  moreOptionsButtonRef: React.RefObject<HTMLButtonElement | null>;
  moreMenuRef: React.RefObject<HTMLDivElement | null>;

  // NEW: Props for Reactions
  reactionsWrapperRef: React.RefObject<HTMLDivElement | null>;
  onSendReaction: (emoji: string) => void;
}

export default function MeetingControlBar({
  meetingCode,
  isMicOn,
  toggleMic,
  isMicLocked = false,
  isCamOn,
  toggleCam,
  isCamLocked = false,
  isScreenSharing,
  toggleScreenShare,
  canShareScreen = true,
  canReact = true,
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
  isHostControlsOpen,
  toggleHostControls,
  endMeeting,
  leaveMeeting,
  isHost,
  isSigningActive = false,
  isSigningReady = true,
  onToggleSigning = () => {},
  moreOptionsWrapperRef,
  moreOptionsButtonRef,
  moreMenuRef,
  reactionsWrapperRef,
  onSendReaction,
}: MeetingControlBarProps) {
  // Available Emojis
  const emojis = ["👍", "❤️", "😂", "👏", "🎉", "😮"];
  const [isEndMenuOpen, setIsEndMenuOpen] = React.useState(false);
  const endCallWrapperRef = React.useRef<HTMLDivElement>(null);
  const [copied, setCopied] = React.useState(false);

  const handleCopyCode = () => {
    navigator.clipboard.writeText(meetingCode).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        isEndMenuOpen &&
        endCallWrapperRef.current &&
        !endCallWrapperRef.current.contains(event.target as Node)
      ) {
        setIsEndMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isEndMenuOpen]);

  return (
    <div className={styles["control-bar"]}>
      <div className={styles["controls-center"]}>
        {/* MIC + device picker */}
        <div className={styles["device-group"]}>
          <button
            className={`${styles["btn-icon"]} ${isMicOn ? `${styles.enabled} ${styles.clicked}` : styles.disabled
              }`}
            data-tooltip={isMicLocked ? "Mic disabled by the host" : isMicOn ? "Mute" : "Unmute"}
            onClick={toggleMic}
            disabled={isMicLocked}
          >
            {isMicOn ? MIC_ON_SVG : MIC_OFF_SVG}
          </button>
          <DeviceSelectMenu kind="audioinput" disabled={isMicLocked} />
        </div>

        {/* CAMERA + device picker */}
        <div className={styles["device-group"]}>
          <button
            className={`${styles["btn-icon"]} ${isCamOn ? `${styles.enabled} ${styles.clicked}` : styles.disabled
              }`}
            data-tooltip={isCamLocked ? "Camera disabled by host" : isCamOn ? "Close Camera" : "Open Camera"}
            onClick={toggleCam}
            disabled={isCamLocked}
          >
            {isCamOn ? CAM_ON_SVG : CAM_OFF_SVG}
          </button>
          <DeviceSelectMenu kind="videoinput" disabled={isCamLocked} />
        </div>

        {/* SHARE SCREEN */}
        <button
          className={`${styles["btn-icon"]} ${styles["share-screen"]} ${styles["desktop-only"]} ${isScreenSharing && styles.clicked
            }`}
          data-tooltip={!canShareScreen ? "Share screen is disabled by the host" : isScreenSharing ? "Stop Sharing" : "Share Screen"}
          onClick={toggleScreenShare}
          disabled={!canShareScreen}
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
            className={`${styles["btn-icon"]} ${styles["desktop-only"]} ${isReactionsOpen && styles.clicked
              }`}
            data-tooltip={canReact ? "Reactions" : "Reactions disabled by host"}
            onClick={() => setIsReactionsOpen(!isReactionsOpen)}
            disabled={!canReact}
          >
            {Reactions_SVG}
          </button>

          {/* Reactions Popup Menu */}
          {isReactionsOpen && canReact && (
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

        {/* SIGN LANGUAGE (toggleable — active state mirrors captions button) */}
        <button
          className={`${styles["btn-icon"]} ${styles["desktop-only"]} ${isSigningActive ? styles.clicked : ""}`}
          data-tooltip={!isSigningReady ? "Loading Sign Recognizer..." : isSigningActive ? "Stop signing" : "Start signing"}
          aria-label={!isSigningReady ? "Loading Sign Recognizer..." : isSigningActive ? "Stop signing" : "Start signing"}
          aria-pressed={isSigningActive}
          onClick={onToggleSigning}
          disabled={!isSigningReady}
        >
          {!isSigningReady ? (
            <i className="fa-solid fa-spinner fa-spin"></i>
          ) : (
            <i className="fa-solid fa-hands-asl-interpreting"></i>
          )}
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
            className={`${styles["more-menu-popup"]} ${!isMenuOpen && styles.hidden
              }`}
            id="moreMenu"
            ref={moreMenuRef}
            aria-hidden={!isMenuOpen}
          >
            {/* Meeting Code inside More Menu */}
            <div className={styles["menu-meeting-info"]}>
              <span style={{ flex: 1, textAlign: 'left', fontWeight: '500', color: 'var(--g-100)', fontSize: '14px', letterSpacing: '1px' }}>
                {meetingCode}
              </span>
              <button
                className={styles["btn-copy"]}
                onClick={(e) => {
                  e.stopPropagation();
                  handleCopyCode();
                }}
                data-tooltip={copied ? "Copied!" : "Copy Code"}
                aria-label="Copy meeting code"
                style={{ marginLeft: '12px' }}
              >
                <i className={`fa-regular ${copied ? "fa-circle-check" : "fa-copy"}`}></i>
              </button>
            </div>

            <div className={styles["hr-separator"]} style={{ margin: '0 8px 8px 8px' }}></div>
            {/* 1. Share Screen (Standard Item) */}
            <button
              className={`${styles["menu-item"]} ${styles["width-600"]}`}
              onClick={() => {
                toggleScreenShare();
                closeMenu();
              }}
              disabled={!canShareScreen}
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
                disabled={!canReact}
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
              className={`${styles["menu-item"]} ${isParticipantsOpen && styles.clicked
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
              className={`${styles["menu-item"]} ${isChatOpen && styles.clicked
                }`}
              onClick={() => {
                toggleChat();
                closeMenu();
              }}
            >
              {Chat_SVG}
              <span>Chat</span>
            </button>

            {isHost && (
              <button
                className={`${styles["menu-item"]} ${isHostControlsOpen && styles.clicked
                  }`}
                onClick={() => {
                  toggleHostControls();
                  closeMenu();
                }}
              >
                {HostControls_SVG}
                <span>Host Controls</span>
              </button>
            )}

            <div
              className={`${styles["hr-separator"]} ${styles["width-600"]}`}
            ></div>

            {/* SPEAKER (audio output) */}
            <DeviceSelectMenu
              kind="audiooutput"
              triggerClassName={styles["menu-item"]}
              triggerTooltip="Speaker"
              triggerIcon={
                <>
                  <i className="fa-solid fa-volume-high"></i>
                  <span>Speaker</span>
                </>
              }
            />

            {/* LANGUAGE (spoken / caption / sign) */}
            <button
              className={styles["menu-item"]}
              onClick={() => {
                setIsSettingsOpen(!isSettingsOpen);
                closeMenu();
              }}
            >
              {SettingsIcon}
              <span>Language</span>
            </button>

            {/* SIGN LANGUAGE (mobile fallback) */}
            <button
              className={`${styles["menu-item"]} ${styles["width-600"]} ${isSigningActive ? styles.clicked : ""}`}
              onClick={() => {
                onToggleSigning();
                closeMenu();
              }}
            >
              <i className="fa-solid fa-hands-asl-interpreting"></i>
              <span>{isSigningActive ? "Stop signing" : "Start signing"}</span>
            </button>
          </div>
        </div>

        {/* END CALL */}
        {isHost ? (
          <div className={styles["end-call-wrapper"]} ref={endCallWrapperRef}>
            <button
              className={`${styles["btn-icon"]} ${styles["btn-end"]}`}
              data-tooltip="Leave or End"
              aria-expanded={isEndMenuOpen}
              onClick={() => setIsEndMenuOpen((open) => !open)}
            >
              {EndCallIcon}
            </button>

            {isEndMenuOpen && (
              <div className={styles["end-call-menu"]}>
                <button
                  className={styles["end-call-menu-item"]}
                  onClick={() => {
                    setIsEndMenuOpen(false);
                    leaveMeeting();
                  }}
                >
                  <span>Leave meeting</span>
                </button>
                <button
                  className={`${styles["end-call-menu-item"]} ${styles.danger}`}
                  onClick={() => {
                    setIsEndMenuOpen(false);
                    endMeeting();
                  }}
                >
                  <span>End for everyone</span>
                </button>
              </div>
            )}
          </div>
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
          className={`${styles["btn-icon"]} ${isChatOpen ? styles.clicked : ""
            }`}
          id="chatBtn"
          data-tooltip="Chat"
          onClick={() => toggleChat()}
        >
          {Chat_SVG}
        </button>

        {isHost && (
          <button
            className={`${styles["btn-icon"]} ${isHostControlsOpen ? styles.clicked : ""
              }`}
            data-tooltip="Host Controls"
            onClick={() => toggleHostControls()}
          >
            {HostControls_SVG}
          </button>
        )}
      </div>
    </div>
  );
}
