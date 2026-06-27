import React from "react";
import styles from "./VideoPreview.module.css";

// --- Local Icons ---

const IconMicOn = () => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
    <path
      d="M10 15.833V18.333"
      stroke="#FAFBFC"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M15.8332 8.33301V9.99967C15.8332 11.5468 15.2186 13.0305 14.1246 14.1245C13.0307 15.2184 11.5469 15.833 9.99984 15.833C8.45274 15.833 6.96901 15.2184 5.87505 14.1245C4.78109 13.0305 4.1665 11.5468 4.1665 9.99967V8.33301"
      stroke="#FAFBFC"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M12.5 4.16699C12.5 2.78628 11.3807 1.66699 10 1.66699C8.61929 1.66699 7.5 2.78628 7.5 4.16699V10.0003C7.5 11.381 8.61929 12.5003 10 12.5003C11.3807 12.5003 12.5 11.381 12.5 10.0003V4.16699Z"
      stroke="#FAFBFC"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
const IconMicOff = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
    <path
      d="M12 19V22"
      stroke="#FAFBFC"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M14.9998 9.33999V4.99999C14.9958 4.32636 14.7651 3.6737 14.345 3.14711C13.9249 2.62053 13.3397 2.25066 12.6838 2.09708C12.0279 1.94349 11.3394 2.01514 10.7292 2.30046C10.119 2.58579 9.62253 3.06819 9.31982 3.66999"
      stroke="#FAFBFC"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M16.95 16.95C15.971 17.9291 14.7237 18.5958 13.3658 18.866C12.0078 19.1361 10.6003 18.9975 9.32115 18.4676C8.042 17.9378 6.94872 17.0405 6.17955 15.8893C5.41039 14.738 4.9999 13.3845 5 12V10"
      stroke="#FAFBFC"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M18.8901 13.23C18.963 12.824 18.9998 12.4124 19.0001 12V10"
      stroke="#FAFBFC"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M2 2L22 22"
      stroke="#FAFBFC"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
const IconCamOn = () => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
    <path
      d="M13.3335 10.8334L17.686 13.7351C17.7487 13.7768 17.8216 13.8008 17.8969 13.8044C17.9722 13.808 18.0471 13.7911 18.1135 13.7555C18.1799 13.7199 18.2355 13.667 18.2742 13.6024C18.313 13.5377 18.3335 13.4638 18.3335 13.3884V6.55839C18.3335 6.48508 18.3142 6.41306 18.2775 6.3496C18.2408 6.28614 18.188 6.23349 18.1244 6.19697C18.0608 6.16045 17.9887 6.14136 17.9154 6.1416C17.8421 6.14185 17.7702 6.16144 17.7068 6.19839L13.3335 8.75006"
      stroke="#FAFBFC"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M11.6665 5H3.33317C2.4127 5 1.6665 5.74619 1.6665 6.66667V13.3333C1.6665 14.2538 2.4127 15 3.33317 15H11.6665C12.587 15 13.3332 14.2538 13.3332 13.3333V6.66667C13.3332 5.74619 12.587 5 11.6665 5Z"
      stroke="#FAFBFC"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
const IconCamOff = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
    <path
      d="M10.6602 6H14.0002C14.5306 6 15.0393 6.21071 15.4144 6.58579C15.7894 6.96086 16.0002 7.46957 16.0002 8V10.5L21.2482 7.438C21.3241 7.39366 21.4105 7.37015 21.4985 7.36985C21.5864 7.36956 21.6729 7.39248 21.7492 7.4363C21.8255 7.48012 21.8889 7.5433 21.9329 7.61945C21.977 7.6956 22.0002 7.78202 22.0002 7.87V16.066"
      stroke="#FAFBFC"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M16 16C16 16.5304 15.7893 17.0391 15.4142 17.4142C15.0391 17.7893 14.5304 18 14 18H4C3.46957 18 2.96086 17.7893 2.58579 17.4142C2.21071 17.0391 2 16.5304 2 16V8C2 7.46957 2.21071 6.96086 2.58579 6.58579C2.96086 6.21071 3.46957 6 4 6H6"
      stroke="#FAFBFC"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M2 2L22 22"
      stroke="#FAFBFC"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

interface VideoPreviewProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  isVideoEnabled: boolean;
  isAudioEnabled: boolean;
  micError: boolean;  
  camError: boolean;  
  permissionDenied: boolean;
  displayName: string;
  avatarUrl?: string | null;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onResetError: (type: 'mic' | 'cam') => void;
}

const VideoPreview = ({
  videoRef,
  isVideoEnabled,
  isAudioEnabled,
  micError,
  camError,
  permissionDenied,
  displayName,
  avatarUrl,
  onToggleMic,
  onToggleCam,
  onResetError,
}: VideoPreviewProps) => {
  // Logic to determine what text to show
  const hasError = micError || camError;
  
  let errorTitle = "Access Denied";
  let errorMessage = "Please allow access to your devices.";

  let showMicActions = false;
  let showCamActions = false;

  if (micError && camError) {
    errorMessage = "Please allow access to both your camera and microphone.";
    showMicActions = true;
    showCamActions = true;
  } else if (micError) {
    errorTitle = "Microphone Blocked";
    errorMessage = "Please allow microphone access to be heard.";
    showMicActions = true;
  } else if (camError) {
    errorTitle = "Camera Blocked";
    errorMessage = "Please allow camera access to be seen.";
    showCamActions = true;
  }
  return (
    <div className={styles["video-preview-card"]}>
      <div className={styles["video-wrapper"]}>
        {/* 1. Camera Feed */}
        {!permissionDenied && (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`${styles["camera-feed"]} ${
              isVideoEnabled ? "" : styles["hidden"]
            }`}
          />
        )}
        {/* Permission Error UI */}
        {hasError && (
          <div className={styles["permission-error-overlay"]}>
            <i className={`fa-solid fa-triangle-exclamation ${styles["warning-icon"]}`} />
            <h3>{errorTitle}</h3>
            <p>{errorMessage}</p>
            
            <div className={styles["error-actions"]}>
              {/* RETRY BUTTON */}
              <button 
                className={styles["btn-retry"]}
                onClick={() => {
                  if (showMicActions) onToggleMic();
                  if (showCamActions) onToggleCam();
                }}
              >
                Try Again
              </button>

              {/* DISMISS BUTTON */}
              <button 
                className={styles["btn-dismiss"]}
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
        {/* 2. Placeholder (Avatar) */}
        {!permissionDenied && !isVideoEnabled && (
          <div className={styles["camera-placeholder"]}>
            {avatarUrl ? (
              <img src={avatarUrl} alt={displayName} className={styles["avatar-image"]} />
            ) : (
              <div className={styles["avatar-preview"]}>
                {/* Handle potential empty string for index [0] */}
                <span>
                  {displayName.length > 0 ? displayName[0].toUpperCase() : "U"}
                </span>
              </div>
            )}
            <p>Camera is off</p>
          </div>
        )}

        {/* 3. Permission Error UI */}
        {permissionDenied && (
          <div className={styles["permission-error-overlay"]}>
            <i
              className={`fa-solid fa-triangle-exclamation ${styles["warning-icon"]}`}
            />
            <h3>Access Denied</h3>
            <p>
              Please allow access to both your camera and microphone to
              continue.
            </p>
            <button
              className={styles["btn-retry"]}
              onClick={() => window.location.reload()}
            >
              Try Again
            </button>
          </div>
        )}

        {/* 4. Controls */}
        {!permissionDenied && (
          <div className={styles["media-controls-overlay"]}>
            <button
              className={`${styles["control-btn"]} ${
                isAudioEnabled ? styles["enabled"] : styles["disabled"]
              }`}
              onClick={onToggleMic}
              data-tooltip={isAudioEnabled ? "Mute" : "Unmute"}
            >
              {isAudioEnabled ? <IconMicOn /> : <IconMicOff />}
            </button>
            <button
              className={`${styles["control-btn"]} ${
                isVideoEnabled ? styles["enabled"] : styles["disabled"]
              }`}
              onClick={onToggleCam}
              data-tooltip={isVideoEnabled ? "Close Camera" : "Open Camera"}
            >
              {isVideoEnabled ? <IconCamOn /> : <IconCamOff />}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default VideoPreview;
