import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import LobbyHeader from "./components/LobbyHeader/LobbyHeader";
import VideoPreview from "./components/VideoPreview/VideoPreview";
import JoinSettings from "./components/JoinSettings/JoinSettings";
import styles from "./JoinMeeting.module.css";
import { authService } from "../../services/auth.service";
import {useMeetingMedia} from "../../contexts/MeetingMediaProvider.tsx";

  /* =========================
      UI Icons (SVGs)
     ========================= */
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


export default function JoinMeeting() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const location = useLocation();

  // --- Initial State Logic ---
  const { code } = useParams<{code: string}>();
  const initialName = location.state?.userName || "";
  const meetingCode = code || "";

  // --- State ---
  const {
    localStream,
    isMicOn,
    isCamOn,
    toggleMic,
    toggleCam,
    micError,
    camError,
    resetError,
  } = useMeetingMedia();

  // const [permissionDenied, setPermissionDenied] = useState(false);
  const [displayName, setDisplayName] = useState(initialName);

  // --- Effect: Attach Stream to Video Element ---
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;

    if (localStream) {
      // 1. Check if we already have a stream playing
      const currentStream = videoEl.srcObject as MediaStream;
      const currentVideoTrack = currentStream?.getVideoTracks()[0];
      const newVideoTrack = localStream.getVideoTracks()[0];

      // 2. PREVENT FLICKER: If the video track hasn't changed, don't reset the source.
      // (Changing audio should not restart the video player)
      if (newVideoTrack && currentVideoTrack && newVideoTrack.id === currentVideoTrack.id) {
        return;
      }

      // 3. Otherwise, assign the new stream and play
      videoEl.srcObject = localStream;
      videoEl.play().catch(e => console.error("Video play failed:", e));
      
    } else {
      // If stream is null, clear the video
      videoEl.srcObject = null;
    }
  }, [localStream]);

  // --- NEW: Fetch User Name on Mount ---
  useEffect(() => {
    console.log("Effect running. Location state:", location.state); // DEBUG LOG

    // If a name was passed via router state, keep it.
    if (location.state?.userName) {
        console.log("Skipping fetch, using location state name:", location.state.userName); // DEBUG LOG
        return;
    }

    const fetchUserName = async () => {
      console.log("Fetching user name..."); // DEBUG LOG
      try {
        const user = await authService.getCurrentUser();
        console.log("Fetched user:", user); // DEBUG LOG

        if (user?.username) {
          console.log("Setting display name to:", user.username); // DEBUG LOG
          setDisplayName(user.username);
        }
      } catch (error) {
        console.error("Failed to fetch user name:", error);
      }
    };

    fetchUserName();
  }, [location.state]);

    /* =========================
      Validation Logic
     ========================= */

  // Check if name is not empty/spaces
  const isNameValid = displayName.trim().length > 0;
  // Button is disabled if: Permission denied OR Name is invalid
  const isJoinDisabled = !isNameValid;


  return (
    <div className={styles["app-container"]}>
      {/* Background Effects */}
      <div className={`${styles["glow-orb"]} ${styles["orb-1"]}`} />
      <div className={`${styles["glow-orb"]} ${styles["orb-2"]}`} />

      {/* 1. Header Component */}
      <LobbyHeader />
      <main className={styles["main-content"]}>
        {/* Navigation */}
        <div className={styles["nav-bar"]}>
          <Link to="/home" className={styles["btn-back"]}>
            <IconBackArrow />
            <span>Back to Dashboard</span>
          </Link>
        </div>

        {/* Content Grid */}
        <div className={styles["setup-grid"]}>
          {/* 2. Left: Video Preview Component */}
          <VideoPreview
            videoRef={videoRef}
            isVideoEnabled={isCamOn}
            isAudioEnabled={isMicOn}
            micError={micError}
            camError={camError}
            permissionDenied={false}
            displayName={displayName}
            onToggleMic={toggleMic}
            onToggleCam={toggleCam}
            onResetError={resetError}
          />

          {/* 3. Right: Join Settings Component */}
          <JoinSettings
            displayName={displayName}
            setDisplayName={setDisplayName}
            meetingCode={meetingCode}
            isJoinDisabled={isJoinDisabled}
            isAudioEnabled={isMicOn}
            isVideoEnabled={isCamOn}
          />
        </div>
      </main>
    </div>
  );
}
