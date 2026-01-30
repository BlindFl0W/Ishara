import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import LobbyHeader from "./components/LobbyHeader/LobbyHeader";
import VideoPreview from "./components/VideoPreview/VideoPreview";
import JoinSettings from "./components/JoinSettings/JoinSettings";
import styles from "./JoinMeeting.module.css";
import {useAuthCheck} from "../../components/useAuthCheck.tsx";

export default function JoinMeeting() {
  useAuthCheck();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const location = useLocation();

  // --- Initial State Logic ---
  const initialName = location.state?.userName || "Ziad";
  const meetingCode = location.state?.meetingCode || "";

  // --- State ---
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [isVideoEnabled, setIsVideoEnabled] = useState(false);
  const [isAudioEnabled, setIsAudioEnabled] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [displayName, setDisplayName] = useState(initialName);

  // --- Effect: Init Lobby Media ---
  useEffect(() => {
    let mounted = true;

    async function initLobby() {
      try {
        setPermissionDenied(false);
        // Request both audio and video
        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });

        if (!mounted) return;

        // Start with tracks disabled (muted/off) according to initial state
        stream.getVideoTracks().forEach((t) => (t.enabled = isVideoEnabled));
        stream.getAudioTracks().forEach((t) => (t.enabled = isAudioEnabled));

        // Attach stream to video element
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

  // --- Controls Handlers ---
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
  const isJoinDisabled = !isNameValid;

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
            isVideoEnabled={isVideoEnabled}
            isAudioEnabled={isAudioEnabled}
            permissionDenied={permissionDenied}
            displayName={displayName}
            onToggleMic={toggleMic}
            onToggleCam={toggleCam}
          />

          {/* 3. Right: Join Settings Component */}
          <JoinSettings
            displayName={displayName}
            setDisplayName={setDisplayName}
            meetingCode={meetingCode}
            isJoinDisabled={isJoinDisabled}
            isAudioEnabled={isAudioEnabled}
            isVideoEnabled={isVideoEnabled}
          />
        </div>
      </main>
    </div>
  );
}
