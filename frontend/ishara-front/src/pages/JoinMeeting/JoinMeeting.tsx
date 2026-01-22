import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import "./JoinMeeting.css";

export default function JoinMeeting() {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  // State
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [isVideoEnabled, setIsVideoEnabled] = useState(false);
  const [isAudioEnabled, setIsAudioEnabled] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const location = useLocation();
  const initialName = location.state?.userName || "Ziad";
  const meetingCode = location.state?.meetingCode || ""; // Optional: if you want to use the code

  const [displayName, setDisplayName] = useState(initialName);

  /* =========================
      Effect 1: Init lobby
     ========================= */
  useEffect(() => {
    let mounted = true;

    async function initLobby() {
      try {
        setPermissionDenied(false);
        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });

        if (!mounted) return;

        stream.getVideoTracks().forEach((t) => (t.enabled = isVideoEnabled));
        stream.getAudioTracks().forEach((t) => (t.enabled = isAudioEnabled));

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }

        setLocalStream(stream);
      } catch (err) {
        console.error("Media error:", err);
        if (mounted) setPermissionDenied(true);
      }
    }

    initLobby();

    return () => {
      mounted = false;
      localStream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* =========================
      Controls
     ========================= */
  const toggleMic = () => {
    if (!localStream) return;
    const enabled = !isAudioEnabled;
    localStream.getAudioTracks().forEach((t) => (t.enabled = enabled));
    setIsAudioEnabled(enabled);
  };

  const toggleCam = () => {
    if (!localStream) return;
    const enabled = !isVideoEnabled;
    localStream.getVideoTracks().forEach((t) => (t.enabled = enabled));
    setIsVideoEnabled(enabled);
  };

  /* =========================
      Validation Logic
     ========================= */
  // Check if name is not empty/spaces
  const isNameValid = displayName.trim().length > 0;
  // Button is disabled if: Permission denied OR Name is invalid
  const isJoinDisabled = permissionDenied || !isNameValid;

  /* =========================
      UI Icons (SVGs)
     ========================= */
  const IconMicOn = () => (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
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
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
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
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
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
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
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
  const IconBackArrow = () => (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M15 19.92L8.48 13.4C7.71 12.63 7.71 11.37 8.48 10.6L15 4.08"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );

  return (
    <div className="app-container">
      <div className="glow-orb orb-1" />
      <div className="glow-orb orb-2" />

      {/* Header - Styled Transparently */}
      <header className="page-header">
        <Link to="/home" className="logo-link">
          <i className="fa-solid fa-hands-asl-interpreting"></i>
          <span className="logo-text">Ishara</span>
        </Link>
      </header>

      <main className="main-content">
        <div className="nav-bar">
          <Link to="/home" className="btn-back">
            <IconBackArrow />
            <span>Back to Dashboard</span>
          </Link>
        </div>

        <div className="setup-grid">
          {/* Video Column */}
          <div className="video-preview-card">
            <div className="video-wrapper">
              {!permissionDenied && (
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`camera-feed ${isVideoEnabled ? "" : "hidden"}`}
                />
              )}

              {!permissionDenied && !isVideoEnabled && (
                <div className="camera-placeholder">
                  <div className="avatar-preview">
                    {/* Handle potential empty string for index [0] */}
                    <span>
                      {displayName.length > 0
                        ? displayName[0].toUpperCase()
                        : "U"}
                    </span>
                  </div>
                  <p>Camera is off</p>
                </div>
              )}

              {/*ERROR MESSAGE */}

              {permissionDenied && (
                <div className="permission-error-overlay">
                  <i className="fa-solid fa-triangle-exclamation warning-icon"></i>
                  <h3>Access Denied</h3>
                  <p>
                    Please allow access to both your camera and microphone to
                    continue.
                  </p>
                  <button
                    className="btn-retry"
                    onClick={() => window.location.reload()}
                  >
                    Try Again
                  </button>
                </div>
              )}

              {!permissionDenied && (
                <div className="media-controls-overlay">
                  <button
                    className={`control-btn ${isAudioEnabled ? "enabled" : "disabled"}`}
                    onClick={toggleMic}
                    data-tooltip={isAudioEnabled ? "Mute" : "Unmute"}
                  >
                    {isAudioEnabled ? <IconMicOn /> : <IconMicOff />}
                  </button>
                  <button
                    className={`control-btn ${isVideoEnabled ? "enabled" : "disabled"}`}
                    onClick={toggleCam}
                    data-tooltip={
                      isVideoEnabled ? "Close Camera" : "Open Camera"
                    }
                  >
                    {isVideoEnabled ? <IconCamOn /> : <IconCamOff />}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Options Column */}
          <div className="join-options-card">
            <div className="card-header">
              <h2>Ready to join?</h2>
              <p>Check your settings below</p>
            </div>

            <div className="form-group">
              <label
                style={{
                  display: "block",
                  marginBottom: "8px",
                  color: "#9ca3af",
                  fontSize: "14px",
                }}
              >
                Display Name
              </label>
              <div className="input-wrapper">
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Enter your name"
                />
              </div>
            </div>

            <div className="device-settings">
              <div className="device-row">
                <i className="fa-solid fa-microphone"></i>
                <select defaultValue="Default Microphone">
                  <option>Default Microphone</option>
                  <option>External Mic (USB)</option>
                </select>
              </div>
              <div className="device-row">
                <i className="fa-solid fa-video"></i>
                <select defaultValue="FaceTime Camera">
                  <option>FaceTime Camera</option>
                  <option>OBS Virtual Camera</option>
                </select>
              </div>
            </div>

            {/* ✅ Validation & Data Passing Logic */}
            <Link
              to={isJoinDisabled ? "#" : "/meeting-room"}
              state={{
                displayName: displayName, // Passes the (possibly edited) name
                meetingCode: meetingCode,
              }} /* ⬅️ Sending data to next page */
              className={`btn btn--primary btn--full ${isJoinDisabled ? "disabled-link" : ""}`}
              onClick={(e) => {
                if (isJoinDisabled) e.preventDefault();
              }}
            >
              Join Now
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
