import React from "react";
import styles from "./MeetingStage.module.css";
import { MIC_ON_SVG, MIC_OFF_SVG, Raise_Hand_SVG } from "../MeetingIcons";

interface MeetingStageProps {
  isDimmed: boolean;
  isCamOn: boolean;
  localVideoRef: React.RefObject<HTMLVideoElement | null>;
  camPlaceholderRef: React.RefObject<HTMLDivElement | null>;
  displayName: string;
  isMicOn: boolean;
  isHandRaised: boolean;
  isCaptionsOpen: boolean;
  captionsPanelRef: React.RefObject<HTMLDivElement | null>;
  micError: boolean;
  camError: boolean;
  onResetError: (type: 'mic' | 'cam') => void;
  onRetryMic: () => void;
  onRetryCam: () => void;
}

export default function MeetingStage({
  isDimmed,
  isCamOn,
  localVideoRef,
  camPlaceholderRef,
  displayName,
  isMicOn,
  isHandRaised,
  isCaptionsOpen,
  captionsPanelRef,
  micError,
  camError,
  onResetError,
  onRetryMic,
  onRetryCam,
}: MeetingStageProps) {
  // --- ERROR LOGIC ---
  const hasError = micError || camError;
  let errorTitle = "Access Denied";
  let errorMessage = "Please check permissions.";
  // ... existing error variables ...
  let showMicActions = false;
  let showCamActions = false;

  if (micError && camError) {
    showMicActions = true; showCamActions = true;
  } else if (micError) {
    showMicActions = true;
  } else if (camError) {
    showCamActions = true;
  }


  if (micError && camError) {
    errorTitle = "Devices Blocked";
    errorMessage = "Allow camera & mic access.";
  } else if (micError) {
    errorTitle = "Mic Blocked";
    errorMessage = "Allow microphone access.";
  } else if (camError) {
    errorTitle = "Camera Blocked";
    errorMessage = "Allow camera access.";
  }
  return (
    <div
      className={`${styles["video-stage"]} ${isDimmed ? styles.dimmed : ""}`}
    >
      <div className={styles["video-section"]}>
        {/* Local Video */}
        <video
          id="local-video"
          // Correct version after CSS Modules
          className={`${styles["video-feed"]} ${isCamOn ? "" : styles.hidden}`}
          autoPlay
          playsInline
          muted
          ref={localVideoRef}
        />

        {/* Camera Placeholder (Only show if OFF and NO Error) */}
        {!isCamOn && !camError && (
          <div
            className={styles["camera-placeholder"]}
            id="camera-placeholder"
            ref={camPlaceholderRef}
          >
            <div className={styles["avatar-preview"]} id="placeholder-avatar">
              {displayName.charAt(0).toUpperCase()}
            </div>
            <p>Your camera is off</p>
          </div>
        )}

        {/* --- NEW: PERMISSION ERROR OVERLAY --- */}
        {hasError && (
          <div className={styles["permission-overlay"]}>
            <i className="fa-solid fa-triangle-exclamation"></i>
            <h3>{errorTitle}</h3>
            <p>{errorMessage}</p>

            <div style={{ display: 'flex', gap: '10px', marginTop: '15px' }}>
              <button 
                className={styles["btn-retry"]} // Ensure you have a style or inline it
                style={{ padding: '8px 16px', borderRadius: '6px', cursor: 'pointer', background: '#3b82f6', color: 'white', border: 'none' }}
                onClick={() => {
                  if (showMicActions) onRetryMic();
                  if (showCamActions) onRetryCam();
                }}
              >
                Try Again
              </button>

              <button 
                style={{ background: 'transparent', border: '1px solid #666', color: '#ccc', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer' }}
                onClick={() => {
                  if (showMicActions) onResetError('mic');
                  if (showCamActions) onResetError('cam');
                }}
              >
                Continue without {showMicActions && showCamActions ? "devices" : showMicActions ? "mic" : "cam"}
              </button>
            </div>
          </div>
        )}
        {/* Signing Badge */}
        <div className={styles["badge-signing"]}>
          <i className="fa-solid fa-hands-asl-interpreting"></i>
          <span>Signing Active</span>
        </div>

        {/* Hand Raised Badge */}
        <div
          className={`${styles["badge-hand-raised"]} ${isHandRaised ? styles.visible : ""}`}
        >
          {Raise_Hand_SVG}

          <span id="handRaisedText">{displayName}</span>
        </div>

        {/* Participant Label */}
        <div className={styles["participant-label"]}>
          <span id="localParticipantName">{displayName}</span>
          <div className={styles["mic-icon"]} id="mic-icon">
            {/* If mic error, show alert icon, otherwise normal mic icon */}
            {micError ? (
              <i
                className="fa-solid fa-exclamation-circle"
                style={{ color: "#ff4d4d" }}
              ></i>
            ) : isMicOn ? (
              MIC_ON_SVG
            ) : (
              MIC_OFF_SVG
            )}
          </div>
        </div>
      </div>
      {/* Captions Section */}
      <div
        className={`${styles["captions-section"]} ${isCaptionsOpen && styles.active}`}
        id="captionsPanel"
        ref={captionsPanelRef}
      >
        {/* static messages kept exactly */}
        <div className={`${styles["message-row"]} ${styles.remote}`.trim()}>
          <div className={styles["avatar"]}>A</div>
          <div className={styles["message-content"]}>
            <span className={styles["sender-name"]}>Ahmed Omar</span>
            <div className={styles["message-text"]}>
              shdbvk lsndkgn sdfbjbk sdb sdkjb sdjkb njdsgkb
            </div>
          </div>
        </div>

        <div className={`${styles["message-row"]} ${styles.remote}`}>
          <div className={styles["avatar"]}>A</div>
          <div className={styles["message-content"]}>
            <span className={styles["sender-name"]}>Ahmed Omar</span>
            <div className={styles["message-text"]}>
              shdbvk lsndkgn sdfbjbk sdb sdkjb sdjkb njdsgkb
            </div>
          </div>
        </div>

        <div className={`${styles["message-row"]} ${styles.local}`}>
          <div className={`${styles.avatar} ${styles["local-avatar"]}`}>
            {displayName.charAt(0).toUpperCase()}{" "}
          </div>

          <div className={styles["message-content"]}>
            <span className={styles["sender-name"]}>You</span>
            <div className={styles["message-text"]}>
              sdljbf sd nsdklng sdg nskdlgn ksdlg sdkl ngsdl ngds
            </div>
          </div>
        </div>

        {/* <!-- NEW Message 4 --> */}
        <div className={`${styles["message-row"]} ${styles.remote}`}>
          <div className={styles["avatar"]}>S</div>

          <div className={styles["message-content"]}>
            <span className={styles["sender-name"]}>Sarah Doe</span>
            <div className={styles["message-text"]}>
              Agreed, let's move forward with that plan.
            </div>
          </div>
        </div>

        {/* <!-- NEW Message 5 --> */}
        <div className={`${styles["message-row"]} ${styles.local}`}>
          <div className={`${styles.avatar} ${styles["local-avatar"]}`}>
            {displayName.charAt(0).toUpperCase()}{" "}
          </div>

          <div className={styles["message-content"]}>
            <span className={styles["sender-name"]}>You</span>
            <div className={styles["message-text"]}>
              Okay, I will update the timeline accordingly.
            </div>
          </div>
        </div>

        {/* <!-- NEW Message 6 --> */}
        <div className={`${styles["message-row"]} ${styles.remote}`}>
          <div className={styles["avatar"]}>S</div>
          <div className={styles["message-content"]}>
            <span className={styles["sender-name"]}>Sarah Doe</span>
            <div className={styles["message-text"]}>
              Agreed, let's move forward with that plan.
            </div>
          </div>
        </div>

        {/* <!-- NEW Message 7 --> */}
        <div className={`${styles["message-row"]} ${styles.local}`}>
          <div className={`${styles.avatar} ${styles["local-avatar"]}`}>
            {displayName.charAt(0).toUpperCase()}
          </div>
          <div className={styles["message-content"]}>
            <span className={styles["sender-name"]}>You</span>
            <div className={styles["message-text"]}>
              Okay, I will update the timeline accordingly.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
