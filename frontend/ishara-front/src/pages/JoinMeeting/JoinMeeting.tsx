import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import LobbyHeader from "./components/LobbyHeader/LobbyHeader";
import VideoPreview from "./components/VideoPreview/VideoPreview";
import JoinSettings from "./components/JoinSettings/JoinSettings";
import styles from "./JoinMeeting.module.css";
import {useAuthCheck} from "../../components/useAuthCheck.tsx";
import { authService } from "../../services/auth.service";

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
  useAuthCheck();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const location = useLocation();

  // --- Initial State Logic ---
  const initialName = location.state?.userName || "Ba";
  const meetingCode = location.state?.meetingCode || "";

  // --- State ---
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [isVideoEnabled, setIsVideoEnabled] = useState(false);
  const [isAudioEnabled, setIsAudioEnabled] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [displayName, setDisplayName] = useState(initialName);

  // --- Effect: Attach Stream to Video Element ---
  useEffect(() => {
    // We run this when stream changes OR when video is enabled (element becomes available)
    if (videoRef.current && localStream) {
      videoRef.current.srcObject = localStream;
      
      // Safety: Explicitly call play() to ensure video restarts after a toggle
      videoRef.current.play().catch(e => console.error("Video play failed:", e));
    }
  }, [localStream, isVideoEnabled]);
  // --- Helper: Update Stream Tracks ---
  const updateStream = (newTrack: MediaStreamTrack | null, type: 'video' | 'audio') => {
    setLocalStream((prevStream) => {
      // 1. Get all current tracks
      const currentTracks = prevStream ? prevStream.getTracks() : [];

      // 2. Separate tracks to keep (different type) vs. tracks to stop (same type)
      const tracksToKeep = currentTracks.filter((t) => t.kind !== type);
      const tracksToStop = currentTracks.filter((t) => t.kind === type);

      // 3. Stop the hardware for the old tracks
      tracksToStop.forEach((t) => t.stop());

      // 4. Build the new list of tracks
      if (newTrack) {
        tracksToKeep.push(newTrack);
      }

      // 5. Create and return a BRAND NEW MediaStream object
      return new MediaStream(tracksToKeep);
    });
  };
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
  
   // --- Controls Handlers ---
  const toggleMic = async () => {
      if (isAudioEnabled) {
        // Turn OFF: Stop hardware
        updateStream(null, 'audio');
        setIsAudioEnabled(false);
      } else {
        // Turn ON: Request hardware
        try {
          setPermissionDenied(false);
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          updateStream(stream.getAudioTracks()[0], 'audio');
          setIsAudioEnabled(true);
        } catch (err) {
          console.error("Mic permission denied:", err);
          setPermissionDenied(true);
        }
      }
  };

  const toggleCam = async () => {
    if (isVideoEnabled) {
      // Turn OFF: Stop hardware
      updateStream(null, 'video');
      setIsVideoEnabled(false);
    } else {
      // Turn ON: Request hardware
      try {
        setPermissionDenied(false);
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        updateStream(stream.getVideoTracks()[0], 'video');
        setIsVideoEnabled(true);
      } catch (err) {
        console.error("Camera permission denied:", err);
        setPermissionDenied(true);
      }
    }
  };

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
