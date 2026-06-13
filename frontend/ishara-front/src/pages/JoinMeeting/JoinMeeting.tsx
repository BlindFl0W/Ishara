import { useCallback, useEffect, useRef, useState } from "react";
import type { StompSubscription } from "@stomp/stompjs";
import { Link, useNavigate, useParams } from "react-router-dom";
import LobbyHeader from "./components/LobbyHeader/LobbyHeader";
import VideoPreview from "./components/VideoPreview/VideoPreview";
import JoinSettings from "./components/JoinSettings/JoinSettings";
import type { JoinStatus } from "./components/JoinSettings/JoinSettings";
import styles from "./JoinMeeting.module.css";
import { authService } from "../../services/auth.service";
import { usePreviewMedia } from "../../hooks/usePreviewMedia";
import { livekitService } from "../../services/livekit.service";
import { stompService } from "../../services/stomp.service";
import { MeetingEventType } from "../../types/meeting.types";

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
  const navigate = useNavigate();
  const waitingRoomSubRef = useRef<StompSubscription | null>(null);
  const requestJoinTokenRef = useRef<() => void>(() => { });

  // --- Initial State Logic ---
  const { code } = useParams<{ code: string }>();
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
  const [displayName, setDisplayName] = useState("");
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

  // --- Load the signed-in user's name for the lobby preview ---
  useEffect(() => {
    let active = true;

    const loadUser = async () => {
      try {
        const user = await authService.getCurrentUser();
        if (!active) return;
        if (user?.name) setDisplayName(user.name);
      } catch (error) {
        console.error("Failed to load current user:", error);
      }
    };

    void loadUser();
    return () => {
      active = false;
    };
  }, []);

  const cleanupWaitingRoomSocket = useCallback(() => {
    waitingRoomSubRef.current?.unsubscribe();
    waitingRoomSubRef.current = null;
    stompService.disconnect();
  }, []);

  const navigateToMeeting = useCallback((token: string, url: string, isHost: boolean) => {
    cleanupWaitingRoomSocket();
    stopTracks();
    navigate(`/meeting/${meetingCode}`, {
      state: {
        micOn: isMicOn,
        camOn: isCamOn,
        livekitToken: token,
        livekitUrl: url,
        isHost,
      },
    });
  }, [
    cleanupWaitingRoomSocket,
    isCamOn,
    isMicOn,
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

          if (event.type === MeetingEventType.MEETING_ENDED) {
            setJoinStatus("denied");
            setStatusMessage("This meeting has ended.");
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
    if (!meetingCode) return;

    setJoinStatus("joining");
    setStatusMessage(null);

    try {
      const tokenData = await livekitService.getToken(meetingCode);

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

      const anyErr = error as any;
      if (anyErr.response?.status === 403) {
        setStatusMessage("This meeting is not currently accepting participants.");
      } else {
        setStatusMessage(anyErr.response?.data?.message || anyErr.message || "Failed to join meeting.");
      }
    }
  }, [meetingCode, navigateToMeeting]);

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

  // The display name comes from the signed-in account, so the join button only
  // needs to guard against an in-flight join request.
  const isJoinDisabled = false;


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
