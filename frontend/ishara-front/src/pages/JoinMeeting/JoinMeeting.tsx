import { useCallback, useEffect, useRef, useState } from "react";
import type { StompSubscription } from "@stomp/stompjs";
import { Link, useNavigate, useParams } from "react-router-dom";
import LobbyHeader from "./components/LobbyHeader/LobbyHeader";
import VideoPreview from "./components/VideoPreview/VideoPreview";
import JoinSettings from "./components/JoinSettings/JoinSettings";
import type { JoinStatus, LanguageEditorState } from "./components/JoinSettings/JoinSettings";
import JoinStatusScreen from "./components/JoinStatusScreen/JoinStatusScreen";
import styles from "./JoinMeeting.module.css";
import { apiClient } from "../../services/api";
import { authService } from "../../services/auth.service";
import { userService } from "../../services/user.service";
import { useLanguages } from "../../contexts/LanguageContext";
import { usePreviewMedia } from "../../hooks/usePreviewMedia";
import { meetingService } from "../../services/meeting.service";
import { stompService } from "../../services/stomp.service";
import { markFreshMeetingNavigation } from "../../utils/meetingNavigation";
import { MeetingEventType } from "../../types/meeting.types";
import type { KnockMeetingResponse, MeetingAccessType } from "../../types/meeting.types";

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

const STATUS_SCREEN_STATES: JoinStatus[] = [
  "waiting",
  "waiting_for_host",
  "denied",
  "blocked",
  "ended",
];

export default function JoinMeeting() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const navigate = useNavigate();
  const waitingRoomSubRef = useRef<StompSubscription | null>(null);
  const meetingTopicSubRef = useRef<StompSubscription | null>(null);
  const requestJoinRef = useRef<() => void>(() => {});
  const connectSocketRef = useRef<(forHost: boolean) => void>(() => {});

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
    audioDevices,
    videoDevices,
    audioOutputDevices,
    selectedAudioId,
    selectedVideoId,
    selectedOutputId,
    selectAudioDevice,
    selectVideoDevice,
    selectOutputDevice,
  } = usePreviewMedia();

  const [displayName, setDisplayName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [joinStatus, setJoinStatus] = useState<JoinStatus>("idle");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isHost, setIsHost] = useState(false);
  const [isRejoin, setIsRejoin] = useState(false);
  const [accessType, setAccessType] = useState<MeetingAccessType>("ADMIT_FIRST");
  const [retryAfterSeconds, setRetryAfterSeconds] = useState<number | null>(null);
  const [isBootstrapped, setIsBootstrapped] = useState(false);

  // --- Pre-join language editor state (seeded from the user's saved preferences) ---
  const { signLanguages, captionLanguages, spokenLanguages, isLoading: languagesLoading } = useLanguages();
  const [signLanguageCode, setSignLanguageCode] = useState("");
  const [captionLanguageCode, setCaptionLanguageCode] = useState("");
  const [spokenLanguageCode, setSpokenLanguageCode] = useState("");
  const [rememberLanguages, setRememberLanguages] = useState(false);

  // --- Effect: Attach Stream to Video Element ---
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;

    if (localStream) {
      const currentStream = videoEl.srcObject as MediaStream;
      const currentVideoTrack = currentStream?.getVideoTracks()[0];
      const newVideoTrack = localStream.getVideoTracks()[0];

      // PREVENT FLICKER: if the video track hasn't changed, don't reset the source.
      if (newVideoTrack && currentVideoTrack && newVideoTrack.id === currentVideoTrack.id) {
        return;
      }

      videoEl.srcObject = localStream;
      videoEl.play().catch((e) => console.error("Video play failed:", e));
    } else {
      videoEl.srcObject = null;
    }
  }, [localStream]);

  const cleanupWaitingRoomSocket = useCallback(() => {
    waitingRoomSubRef.current?.unsubscribe();
    meetingTopicSubRef.current?.unsubscribe();
    waitingRoomSubRef.current = null;
    meetingTopicSubRef.current = null;
    stompService.disconnect();
  }, []);

  const navigateToMeeting = useCallback((payload: KnockMeetingResponse) => {
    cleanupWaitingRoomSocket();
    stopTracks();
    // Mark this as a fresh in-app join so MeetingRoom doesn't mistake it for a reload.
    markFreshMeetingNavigation(meetingCode);
    navigate(`/meeting/${meetingCode}`, {
      state: {
        micOn: isMicOn,
        camOn: isCamOn,
        livekitToken: payload.token,
        livekitUrl: payload.url,
        isHost: payload.isHost,
        // Green-room selections (seeded from saved prefs, possibly edited) are authoritative.
        signLanguageCode: signLanguageCode || null,
        captionLanguageCode: captionLanguageCode || null,
        spokenLanguageCode: spokenLanguageCode || null,
      },
    });
  }, [
    cleanupWaitingRoomSocket,
    isCamOn,
    isMicOn,
    meetingCode,
    navigate,
    stopTracks,
    signLanguageCode,
    captionLanguageCode,
    spokenLanguageCode,
  ]);

  // Subscribe to the waiting-room events. `forHost` (i.e. WAITING_FOR_HOST) additionally
  // listens on the meeting topic for MEETING_STARTED so the user re-knocks with no polling.
  const connectWaitingRoomSocket = useCallback((forHost: boolean) => {
    const jwtToken = apiClient.getAccessToken();
    if (!jwtToken) return;

    stompService.connect(
      jwtToken,
      () => {
        // Per-user queue: admit (token pushed here) / deny / meeting-ended.
        if (!waitingRoomSubRef.current) {
          waitingRoomSubRef.current = stompService.subscribeUserMeetingEvents((event) => {
            if (event.type === MeetingEventType.PARTICIPANT_ADMITTED) {
              const payload = event.data as KnockMeetingResponse | null;
              if (payload?.token && payload.url) {
                setStatusMessage("The host admitted you. Joining now…");
                navigateToMeeting(payload);
              }
            }
            if (event.type === MeetingEventType.PARTICIPANT_DENIED) {
              setJoinStatus("denied");
              setStatusMessage("The host declined your request to join this meeting.");
              cleanupWaitingRoomSocket();
            }
            if (event.type === MeetingEventType.MEETING_ENDED) {
              setJoinStatus("ended");
              setStatusMessage("This meeting has ended.");
              cleanupWaitingRoomSocket();
            }
          });
        }

        // Meeting topic: only while waiting for the host to start.
        if (forHost && !meetingTopicSubRef.current) {
          meetingTopicSubRef.current = stompService.subscribeMeetingEvents(meetingCode, (event) => {
            if (event.type === MeetingEventType.MEETING_STARTED) {
              requestJoinRef.current();
            }
          });
        }
      },
      (message) => {
        console.warn("[JoinMeeting] Waiting-room socket failed:", message);
      },
    );
  }, [cleanupWaitingRoomSocket, meetingCode, navigateToMeeting]);

  useEffect(() => {
    connectSocketRef.current = connectWaitingRoomSocket;
  }, [connectWaitingRoomSocket]);

  // Primary action: host starts the meeting, participant knocks. Both return a
  // KnockMeetingResponse; we branch on its status. The admit token (for WAITING) arrives
  // later over the socket — there is no second HTTP request and no polling.
  const requestJoin = useCallback(async () => {
    if (!meetingCode) return;

    setJoinStatus("joining");
    setStatusMessage(null);
    setRetryAfterSeconds(null);

    try {
      // When asked to remember, persist the language choices first so the freshly minted
      // token carries them. A failure here is non-blocking — the choices are still applied
      // to LiveKit metadata for this session after joining.
      if (rememberLanguages) {
        try {
          await userService.updateLanguagePreferences({
            signLanguageCode: signLanguageCode || null,
            captionLanguageCode: captionLanguageCode || null,
            spokenLanguageCode: spokenLanguageCode || null,
          });
        } catch (prefsError) {
          console.warn("Failed to persist language preferences:", prefsError);
        }
      }

      const result = isHost
        ? await meetingService.startMeeting(meetingCode)
        : await meetingService.knock(meetingCode);

      switch (result.status) {
        case "JOINED":
          if (result.token && result.url) {
            navigateToMeeting(result);
          } else {
            setJoinStatus("error");
            setStatusMessage("The server did not return a valid token. Please try again.");
          }
          break;
        case "WAITING":
          setJoinStatus("waiting");
          setStatusMessage(null);
          connectWaitingRoomSocket(false);
          break;
        case "WAITING_FOR_HOST":
          setJoinStatus("waiting_for_host");
          setStatusMessage(null);
          connectWaitingRoomSocket(true);
          break;
        case "ENDED":
          setJoinStatus("ended");
          setStatusMessage("This meeting has ended.");
          break;
        case "BLOCKED":
          setJoinStatus("blocked");
          setRetryAfterSeconds(result.retryAfterSeconds ?? null);
          setStatusMessage(null);
          break;
        default:
          setJoinStatus("error");
          setStatusMessage("You cannot join this meeting.");
      }
    } catch (error) {
      console.error("Failed to join meeting:", error);
      setJoinStatus("error");
      setStatusMessage((error as Error).message || "Failed to join meeting.");
    }
  }, [
    meetingCode,
    isHost,
    navigateToMeeting,
    connectWaitingRoomSocket,
    rememberLanguages,
    signLanguageCode,
    captionLanguageCode,
    spokenLanguageCode,
  ]);

  useEffect(() => {
    requestJoinRef.current = () => {
      void requestJoin();
    };
  }, [requestJoin]);

  // --- On mount: load user + meeting, detect host, and restore waiting state on reload ---
  useEffect(() => {
    if (!meetingCode) return;
    let active = true;

    const bootstrap = async () => {
      try {
        const [user, detail] = await Promise.all([
          authService.getCurrentUser(),
          meetingService.getMeetingDetail(meetingCode),
        ]);
        if (!active) return;

        if (user?.name) setDisplayName(user.name);
        if (user?.avatarUrl) setAvatarUrl(user.avatarUrl);
        setSignLanguageCode(user.preferredSignLanguage?.code ?? "");
        setCaptionLanguageCode(user.preferredCaptionLanguage?.code ?? "");
        setSpokenLanguageCode(user.preferredSpokenLanguage?.code ?? "");
        setIsHost(detail.host.id === user.id);
        // Already admitted (active or sticky) → the primary button reads "Rejoin".
        setIsRejoin(detail.currentUserAdmitted === true);
        // Open meetings have no waiting room → the button reads "Join" not "Ask to join".
        if (detail.accessType) setAccessType(detail.accessType);

        if (detail.status === "ENDED" || detail.status === "CANCELED") {
          setJoinStatus("ended");
          setStatusMessage("This meeting has ended.");
          return;
        }

        // Reload while waiting: own row is still PENDING → re-enter the waiting screen
        // and reconnect the socket WITHOUT re-knocking (the host is not re-notified).
        const ownPending = detail.participants.find(
          (p) => p.user.id === user.id && p.leftAt === null && p.waitingRoomStatus === "PENDING",
        );
        if (ownPending) {
          setJoinStatus("waiting");
          setStatusMessage(null);
          connectSocketRef.current(false);
        }
      } catch (error) {
        console.error("Failed to load meeting/user:", error);
      } finally {
        if (active) setIsBootstrapped(true);
      }
    };

    void bootstrap();
    return () => {
      active = false;
    };
  }, [meetingCode]);

  // Tear the socket down when leaving the lobby.
  useEffect(() => cleanupWaitingRoomSocket, [cleanupWaitingRoomSocket]);

  const handleLeave = useCallback(async () => {
    // Only a WAITING knocker has a server-side PENDING row to cancel; WAITING_FOR_HOST
    // never created one.
    if (joinStatus === "waiting") {
      try {
        await meetingService.cancelKnock(meetingCode);
      } catch (error) {
        console.warn("Failed to cancel knock:", error);
      }
    }
    cleanupWaitingRoomSocket();
    stopTracks();
    navigate("/home");
  }, [joinStatus, meetingCode, cleanupWaitingRoomSocket, stopTracks, navigate]);

  const handleBackToDashboard = useCallback(() => {
    cleanupWaitingRoomSocket();
    stopTracks();
    navigate("/home");
  }, [cleanupWaitingRoomSocket, stopTracks, navigate]);

  const showStatusScreen = STATUS_SCREEN_STATES.includes(joinStatus);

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
          {/* 2. Left: Video Preview Component (stays live while waiting) */}
          <VideoPreview
            videoRef={videoRef}
            isVideoEnabled={isCamOn}
            isAudioEnabled={isMicOn}
            micError={micError}
            camError={camError}
            permissionDenied={false}
            displayName={displayName}
            avatarUrl={avatarUrl}
            onToggleMic={toggleMic}
            onToggleCam={toggleCam}
            onResetError={resetError}
          />

          {/* 3. Right: Settings (idle/joining/error) or status screen */}
          {showStatusScreen ? (
            <JoinStatusScreen
              status={joinStatus as "waiting" | "waiting_for_host" | "denied" | "blocked" | "ended"}
              message={statusMessage}
              retryAfterSeconds={retryAfterSeconds}
              onLeave={() => void handleLeave()}
              onBackToDashboard={handleBackToDashboard}
            />
          ) : (
            <JoinSettings
              isJoinDisabled={!isBootstrapped}
              isHost={isHost}
              isRejoin={isRejoin}
              accessType={accessType}
              joinStatus={joinStatus}
              statusMessage={statusMessage}
              deviceEditor={{
                audioDevices,
                videoDevices,
                audioOutputDevices,
                selectedAudioId,
                selectedVideoId,
                selectedOutputId,
                onAudioDeviceChange: selectAudioDevice,
                onVideoDeviceChange: selectVideoDevice,
                onAudioOutputChange: selectOutputDevice,
              }}
              languageEditor={{
                signLanguages,
                captionLanguages,
                spokenLanguages,
                signLanguageCode,
                captionLanguageCode,
                spokenLanguageCode,
                rememberLanguages,
                isLoading: languagesLoading,
                onSignLanguageChange: setSignLanguageCode,
                onCaptionLanguageChange: setCaptionLanguageCode,
                onSpokenLanguageChange: setSpokenLanguageCode,
                onRememberLanguagesChange: setRememberLanguages,
              } satisfies LanguageEditorState}
              onJoin={() => void requestJoin()}
            />
          )}
        </div>
      </main>
    </div>
  );
}
