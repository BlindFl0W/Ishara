import { useCallback, useEffect, useRef, useState } from "react";
import type { StompSubscription } from "@stomp/stompjs";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import LobbyHeader from "./components/LobbyHeader/LobbyHeader";
import VideoPreview from "./components/VideoPreview/VideoPreview";
import JoinSettings from "./components/JoinSettings/JoinSettings";
import type { JoinStatus } from "./components/JoinSettings/JoinSettings";
import styles from "./JoinMeeting.module.css";
import { authService } from "../../services/auth.service";
import { usePreviewMedia } from "../../hooks/usePreviewMedia";
import { livekitService } from "../../services/livekit.service";
import { meetingService } from "../../services/meeting.service";
import { stompService } from "../../services/stomp.service";
import { MeetingEventType } from "../../types/meeting.types";
import type { MeetingDetailResponse } from "../../types/meeting.types";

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
  const navigate = useNavigate();
  const waitingRoomSubRef = useRef<StompSubscription | null>(null);
  const requestJoinTokenRef = useRef<() => void>(() => {});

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
    stopTracks,
  } = usePreviewMedia();

  // const [permissionDenied, setPermissionDenied] = useState(false);
  const [displayName, setDisplayName] = useState(initialName);
  const [meetingDetail, setMeetingDetail] = useState<MeetingDetailResponse | null>(null);
  const [joinStatus, setJoinStatus] = useState<JoinStatus>("idle");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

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
        const [user, detail] = await Promise.all([
          authService.getCurrentUser(),
          meetingService.getMeetingDetail(meetingCode),
        ]);
        console.log("Fetched user:", user); // DEBUG LOG

        if (user?.username) {
          console.log("Setting display name to:", user.username); // DEBUG LOG
          setDisplayName(user.username);
        }
        setMeetingDetail(detail);
      } catch (error) {
        console.error("Failed to fetch user name:", error);
      }
    };

    fetchUserName();
  }, [location.state, meetingCode]);

  useEffect(() => {
    if (!location.state?.userName) return;
    void meetingService.getMeetingDetail(meetingCode)
      .then(setMeetingDetail)
      .catch((error) => console.error("Failed to fetch meeting detail:", error));
  }, [location.state, meetingCode]);

  const cleanupWaitingRoomSocket = useCallback(() => {
    waitingRoomSubRef.current?.unsubscribe();
    waitingRoomSubRef.current = null;
    stompService.disconnect();
  }, []);

  const navigateToMeeting = useCallback((token: string, url: string, isHost: boolean) => {
    cleanupWaitingRoomSocket();
    stopTracks();
    const shouldMuteOnJoin = !isHost && meetingDetail?.settings?.muteOnJoin === true;
    navigate(`/meeting/${meetingCode}`, {
      state: {
        userName: displayName.trim(),
        micOn: shouldMuteOnJoin ? false : isMicOn,
        camOn: isCamOn,
        livekitToken: token,
        livekitUrl: url,
        isHost,
      },
    });
  }, [
    cleanupWaitingRoomSocket,
    displayName,
    isCamOn,
    isMicOn,
    meetingDetail,
    meetingCode,
    navigate,
    stopTracks,
  ]);

  const connectWaitingRoomSocket = useCallback(() => {
    const jwtToken = localStorage.getItem("accessToken");
    if (!jwtToken || waitingRoomSubRef.current) return;

    stompService.connect(
      jwtToken,
      () => {
        waitingRoomSubRef.current = stompService.subscribeUserMeetingEvents((event) => {
          if (event.type === MeetingEventType.PARTICIPANT_ADMITTED) {
            setStatusMessage("The host admitted you. Joining now...");
            requestJoinTokenRef.current();
          }

          if (event.type === MeetingEventType.PARTICIPANT_DENIED) {
            setJoinStatus("denied");
            setStatusMessage("The host denied your request to join this meeting.");
            cleanupWaitingRoomSocket();
          }
        });
      },
      (message) => {
        console.warn("[JoinMeeting] Waiting-room socket failed:", message);
      }
    );
  }, [cleanupWaitingRoomSocket]);

  const requestJoinToken = useCallback(async () => {
    if (!meetingCode || !displayName.trim()) return;

    setJoinStatus("joining");
    setStatusMessage(null);

    try {
      const tokenData = await livekitService.getToken(meetingCode, displayName);

      if (tokenData.status === "JOINED" && tokenData.token && tokenData.url) {
        navigateToMeeting(tokenData.token, tokenData.url, tokenData.isHost);
        return;
      }

      if (tokenData.status === "WAITING") {
        setJoinStatus("waiting");
        setStatusMessage("Waiting for the host to admit you.");
        return;
      }

      setJoinStatus("denied");
      setStatusMessage("You cannot join this meeting.");
    } catch (error) {
      console.error("Failed to request LiveKit token:", error);
      setJoinStatus("error");
      setStatusMessage((error as Error).message || "Failed to join meeting.");
    }
  }, [displayName, meetingCode, navigateToMeeting]);

  useEffect(() => {
    requestJoinTokenRef.current = () => {
      void requestJoinToken();
    };
  }, [requestJoinToken]);

  useEffect(() => {
    if (joinStatus !== "waiting") return;

    connectWaitingRoomSocket();

    const retryId = window.setInterval(() => {
      void requestJoinToken();
    }, 5000);

    return () => window.clearInterval(retryId);
  }, [connectWaitingRoomSocket, joinStatus, requestJoinToken]);

  useEffect(() => cleanupWaitingRoomSocket, [cleanupWaitingRoomSocket]);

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
            isJoinDisabled={isJoinDisabled}
            joinStatus={joinStatus}
            statusMessage={statusMessage}
            onJoin={() => void requestJoinToken()}
          />
        </div>
      </main>
    </div>
  );
}
