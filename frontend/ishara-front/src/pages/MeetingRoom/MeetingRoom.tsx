import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { StompSubscription } from "@stomp/stompjs";
import {
  LiveKitRoom,
  RoomAudioRenderer,
  useDataChannel,
  useLocalParticipant,
  useParticipants,
  useRoomContext,
} from "@livekit/components-react";
import {
  ConnectionState,
  DisconnectReason,
  LocalParticipant,
  LocalVideoTrack,
  RemoteParticipant,
  RoomEvent,
  Track,
  VideoPresets,
  type Participant,
} from "livekit-client";
import { useSignKeypointPublisher } from "./hooks/useSignKeypointPublisher";
import { useMediaPipeHolistic } from "./hooks/useMediaPipeHolistic";
import { useSignSegmentControl } from "./hooks/useSignSegmentControl";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import styles from "./MeetingRoom.module.css";

import MeetingStage from "./components/MeetingStage/MeetingStage";
import MeetingSidebar from "./components/MeetingSidebar/MeetingSidebar";
import MeetingControlBar from "./components/MeetingControlBar/MeetingControlBar";
import MeetingTopBar from "./components/MeetingTopBar/MeetingTopBar";
import HostControlsSidebar from "./components/HostControlsSidebar/HostControlsSidebar";
import { apiClient } from "../../services/api";
import { authService } from "../../services/auth.service";
import { meetingService } from "../../services/meeting.service";
import { stompService } from "../../services/stomp.service";
import { userService } from "../../services/user.service";
import { useLanguages } from "../../contexts/LanguageContext";
import {
  parseParticipantMetadata,
  parseRoomMetadata,
  type ReactionPayload,
  type RoomMetadata,
} from "../../utils/livekitMetadata";
import { consumeFreshMeetingNavigation } from "../../utils/meetingNavigation";
import { playJoinSound, playLeaveSound, playHandRaiseSound } from "../../utils/meetingSounds";
import { getPreferredAudioInput, getPreferredVideoInput, getPreferredAudioOutput } from "../../utils/mediaDevicePrefs";
import type {
  ChatMessageResponse,
  MeetingAccessType,
  MeetingDetailResponse,
  MeetingParticipantResponse,
  RaisedHand,
  SummaryLanguage,
} from "../../types/meeting.types";

type MeetingBootstrapState = "initializing" | "ready" | "error" | "ended";

type FloatingReaction = {
  id: number;
  emoji: string;
  sender: string;
  left: number;
};

type MeetingRouteState = {
  micOn?: boolean;
  camOn?: boolean;
  livekitToken?: string;
  livekitUrl?: string;
  isHost?: boolean;
  signLanguageCode?: string | null;
  captionLanguageCode?: string | null;
  spokenLanguageCode?: string | null;
};

/** Short two-note chime via WebAudio (no asset) when a new participant knocks. */
function playKnockChime() {
  try {
    const AudioCtxCtor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxCtor) return;
    const ctx = new AudioCtxCtor();
    const now = ctx.currentTime;
    ([[880, 0], [1174.66, 0.12]] as const).forEach(([freq, offset]) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      osc.connect(gain);
      gain.connect(ctx.destination);
      const t = now + offset;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.14, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      osc.start(t);
      osc.stop(t + 0.4);
    });
    window.setTimeout(() => void ctx.close(), 800);
  } catch {
    // WebAudio unavailable — silently skip.
  }
}

function useMeetingBackendState(meetingCode: string) {
  const [meetingDetail, setMeetingDetail] = useState<MeetingDetailResponse | null>(null);
  const [participants, setParticipants] = useState<MeetingParticipantResponse[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessageResponse[]>([]);
  const [currentUserId, setCurrentUserId] = useState<number | null>(null);
  const [displayName, setDisplayName] = useState("User");
  const [savedSignLanguageCode, setSavedSignLanguageCode] = useState<string | null>(null);
  const [savedCaptionLanguageCode, setSavedCaptionLanguageCode] = useState<string | null>(null);
  const [savedSpokenLanguageCode, setSavedSpokenLanguageCode] = useState<string | null>(null);
  const eventSubRef = useRef<StompSubscription | null>(null);
  const chatSubRef = useRef<StompSubscription | null>(null);

  const refreshParticipants = useCallback(async () => {
    if (!meetingCode) return;
    try {
      const activeParticipants = await meetingService.getParticipants(meetingCode);
      setParticipants(activeParticipants);
    } catch (error) {
      console.warn("[MeetingRoom] Failed to refresh participants:", error);
    }
  }, [meetingCode]);

  const knownWaitingIdsRef = useRef<Set<number>>(new Set());

  // Key by user.id (not participantId): a user who re-knocks gets a fresh participant
  // row, so dedup on the stable user id keeps the waiting list to one entry per user.
  const updateParticipant = useCallback((participant: MeetingParticipantResponse) => {
    setParticipants((prev) => {
      const next = prev.filter((p) => p.user.id !== participant.user.id);
      return [...next, participant];
    });
  }, []);

  // Drop a user's PENDING row when they cancel their knock (KNOCK_CANCELED).
  const removeWaitingParticipant = useCallback((userId: number) => {
    setParticipants((prev) =>
      prev.filter((p) => !(p.user.id === userId && p.waitingRoomStatus === "PENDING")),
    );
  }, []);

  // Prune the known-waiting set once a user is no longer pending (admitted / denied /
  // left) so a later re-knock chimes again.
  useEffect(() => {
    const pendingIds = new Set(
      participants.filter((p) => p.waitingRoomStatus === "PENDING").map((p) => p.user.id),
    );
    knownWaitingIdsRef.current.forEach((id) => {
      if (!pendingIds.has(id)) knownWaitingIdsRef.current.delete(id);
    });
  }, [participants]);

  useEffect(() => {
    let active = true;

    const init = async () => {
      try {
        const [user, detail, chat] = await Promise.all([
          authService.getCurrentUser(),
          meetingService.getMeetingDetail(meetingCode),
          meetingService.getChatHistory(meetingCode),
        ]);

        if (!active) return;
        setCurrentUserId(user.id);
        setDisplayName(user.name || "User");
        setSavedSignLanguageCode(user.preferredSignLanguage?.code ?? null);
        setSavedCaptionLanguageCode(user.preferredCaptionLanguage?.code ?? null);
        setSavedSpokenLanguageCode(user.preferredSpokenLanguage?.code ?? null);
        setMeetingDetail(detail);
        setParticipants(detail.participants);
        setChatMessages(chat);
        // Seed the known-waiting set so participants already waiting at load don't chime.
        knownWaitingIdsRef.current = new Set(
          detail.participants
            .filter((p) => p.waitingRoomStatus === "PENDING")
            .map((p) => p.user.id),
        );

        const jwtToken = apiClient.getAccessToken();
        if (!jwtToken) return;

        stompService.connect(
          jwtToken,
          () => {
            if (!active) return;
            eventSubRef.current = stompService.subscribeMeetingEvents(meetingCode, (event) => {
              if (event.type === "PARTICIPANT_WAITING" && event.data) {
                const waiting = event.data as MeetingParticipantResponse;
                updateParticipant(waiting);
                // Chime once per genuinely new knocker.
                if (!knownWaitingIdsRef.current.has(event.userId)) {
                  knownWaitingIdsRef.current.add(event.userId);
                  playKnockChime();
                }
              }
              if (event.type === "KNOCK_CANCELED") {
                removeWaitingParticipant(event.userId);
                knownWaitingIdsRef.current.delete(event.userId);
              }
            });

            chatSubRef.current = stompService.subscribeMeetingChat(meetingCode, (message) => {
              setChatMessages((prev) => [...prev, message]);
            });
          },
          (message) => {
            console.warn("[MeetingRoom] STOMP connection failed:", message);
          },
        );
      } catch (error) {
        console.error("[MeetingRoom] Failed to load backend meeting state:", error);
      }
    };

    void init();

    return () => {
      active = false;
      eventSubRef.current?.unsubscribe();
      chatSubRef.current?.unsubscribe();
      eventSubRef.current = null;
      chatSubRef.current = null;
      stompService.disconnect();
    };
  }, [meetingCode, updateParticipant, removeWaitingParticipant]);

  const sendChatMessage = useCallback((message: string) => {
    stompService.sendChat(meetingCode, { message });
  }, [meetingCode]);

  return {
    meetingDetail,
    participants,
    chatMessages,
    currentUserId,
    displayName,
    savedSignLanguageCode,
    savedCaptionLanguageCode,
    savedSpokenLanguageCode,
    refreshParticipants,
    sendChatMessage,
  };
}

type MeetingLanguageSettingsProps = {
  isOpen: boolean;
  signLanguageCode: string;
  captionLanguageCode: string;
  spokenLanguageCode: string;
  rememberChoice: boolean;
  isSaving: boolean;
  error: string;
  requiresCaptionLanguage: boolean;
  onClose: () => void;
  onSave: () => void;
  onSignLanguageChange: (code: string) => void;
  onCaptionLanguageChange: (code: string) => void;
  onSpokenLanguageChange: (code: string) => void;
  onRememberChoiceChange: (remember: boolean) => void;
};

function MeetingLanguageSettingsModal({
  isOpen,
  signLanguageCode,
  captionLanguageCode,
  spokenLanguageCode,
  rememberChoice,
  isSaving,
  error,
  requiresCaptionLanguage,
  onClose,
  onSave,
  onSignLanguageChange,
  onCaptionLanguageChange,
  onSpokenLanguageChange,
  onRememberChoiceChange,
}: MeetingLanguageSettingsProps) {
  const { signLanguages, captionLanguages, spokenLanguages, isLoading } = useLanguages();
  // Spoken and caption are required; sign is optional.
  const isIncomplete = !spokenLanguageCode || !captionLanguageCode;

  if (!isOpen) return null;

  return (
    <div className={styles["settings-backdrop"]} role="presentation" onClick={onClose}>
      <div
        className={styles["settings-modal"]}
        role="dialog"
        aria-modal="true"
        aria-labelledby="meeting-language-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className={styles["settings-modal-header"]}>
          <h2 id="meeting-language-title">In-Meeting Language</h2>
          <button
            type="button"
            className={styles["settings-close"]}
            onClick={onClose}
            aria-label="Close settings"
          >
            x
          </button>
        </div>

        {requiresCaptionLanguage && (
          <div className={styles["settings-warning"]}>
            Choose a caption language before turning captions on.
          </div>
        )}

        {error && <div className={styles["settings-error"]}>{error}</div>}

        <div className={styles["settings-field"]}>
          <label htmlFor="meetingSpokenLanguage">Spoken language</label>
          <select
            id="meetingSpokenLanguage"
            value={spokenLanguageCode}
            disabled={isLoading || isSaving}
            onChange={(event) => onSpokenLanguageChange(event.target.value)}
          >
            <option value="" disabled>Select the language you speak</option>
            {spokenLanguages.map((language) => (
              <option key={language.code} value={language.code}>
                {language.name}
              </option>
            ))}
          </select>
        </div>

        <div className={styles["settings-field"]}>
          <label htmlFor="meetingCaptionLanguage">Caption language</label>
          <select
            id="meetingCaptionLanguage"
            value={captionLanguageCode}
            disabled={isLoading || isSaving}
            onChange={(event) => onCaptionLanguageChange(event.target.value)}
          >
            <option value="" disabled>Select a caption language</option>
            {captionLanguages.map((language) => (
              <option key={language.code} value={language.code}>
                {language.name}
              </option>
            ))}
          </select>
        </div>

        <div className={styles["settings-field"]}>
          <label htmlFor="meetingSignLanguage">Sign language</label>
          <select
            id="meetingSignLanguage"
            value={signLanguageCode}
            disabled={isLoading || isSaving}
            onChange={(event) => onSignLanguageChange(event.target.value)}
          >
            <option value="">Not selected</option>
            {signLanguages.map((language) => (
              <option key={language.code} value={language.code}>
                {language.name}
              </option>
            ))}
          </select>
        </div>

        <label className={styles["settings-checkbox"]}>
          <input
            type="checkbox"
            checked={rememberChoice}
            disabled={isSaving}
            onChange={(event) => onRememberChoiceChange(event.target.checked)}
          />
          <span>Remember my choice</span>
        </label>

        <div className={styles["settings-actions"]}>
          <button
            type="button"
            className={`${styles["settings-button"]} ${styles.secondary}`}
            onClick={onClose}
            disabled={isSaving}
          >
            Cancel
          </button>
          <button
            type="button"
            className={`${styles["settings-button"]} ${styles.primary}`}
            onClick={onSave}
            disabled={isSaving || isLoading || isIncomplete}
          >
            {isSaving ? "Saving..." : "Apply"}
          </button>
        </div>
      </div>
    </div>
  );
}

function MeetingRoomInner({
  meetingCode,
  tokenIsHost,
  initialSignLanguageCode,
  initialCaptionLanguageCode,
  initialSpokenLanguageCode,
  onEnded,
}: {
  meetingCode: string;
  tokenIsHost: boolean;
  initialSignLanguageCode?: string | null;
  initialCaptionLanguageCode?: string | null;
  initialSpokenLanguageCode?: string | null;
  onEnded: () => void;
}) {
  const navigate = useNavigate();
  const room = useRoomContext();
  const livekitParticipants = useParticipants();
  const {
    localParticipant,
    isMicrophoneEnabled,
    isCameraEnabled,
    isScreenShareEnabled,
  } = useLocalParticipant();
  const {
    meetingDetail,
    participants,
    chatMessages,
    currentUserId,
    displayName: backendDisplayName,
    savedSignLanguageCode,
    savedCaptionLanguageCode,
    savedSpokenLanguageCode,
    refreshParticipants,
    sendChatMessage,
  } = useMeetingBackendState(meetingCode);

  const displayName = backendDisplayName;
  // The caption agent joins as a real participant (so its transcriptions reach browsers) but is
  // not a human in the meeting — exclude it from the roster count and the participants list.
  const humanParticipants = useMemo(
    () => livekitParticipants.filter((p) => !p.isAgent),
    [livekitParticipants],
  );
  const remoteParticipants = useMemo(
    () => humanParticipants.filter((p): p is RemoteParticipant => p instanceof RemoteParticipant),
    [humanParticipants],
  );
  const waitingParticipants = useMemo(() => {
    const byUser = new Map<number, MeetingParticipantResponse>();
    participants
      .filter((p) => p.waitingRoomStatus === "PENDING")
      .forEach((p) => byUser.set(p.user.id, p));
    return Array.from(byUser.values());
  }, [participants]);

  const [chatInput, setChatInput] = useState("");
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isCaptionsOpen, setIsCaptionsOpen] = useState(false);
  const [isSigningActive, setIsSigningActive] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isParticipantsOpen, setIsParticipantsOpen] = useState(false);
  const [isHostControlsOpen, setIsHostControlsOpen] = useState(false);
  const [isReactionsOpen, setIsReactionsOpen] = useState(false);

  // Extract cameraTrack from local participant
  const cameraTrack = (localParticipant?.getTrackPublication(Track.Source.Camera)?.videoTrack ||
    localParticipant?.getTrackPublication(Track.Source.Camera)?.track) as LocalVideoTrack | undefined;

  // Mount MediaPipe Holistic processor eagerly to load scripts from CDN
  const { rawKpRef, frameQueueRef, isReady: isMediaPipeReady } = useMediaPipeHolistic(cameraTrack);

  // Manual SPACE-key segmentation control (inert unless VITE_SIGN_SEGMENTATION=manual).
  // `isSegmentRecording` drives the signer-tile highlight while an utterance is buffering.
  const { recordingRef: segmentRecordingRef, isSegmentRecording } = useSignSegmentControl(isSigningActive);

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [signLanguageCode, setSignLanguageCode] = useState(initialSignLanguageCode ?? "");
  const [captionLanguageCode, setCaptionLanguageCode] = useState(initialCaptionLanguageCode ?? "");
  const [spokenLanguageCode, setSpokenLanguageCode] = useState(initialSpokenLanguageCode ?? "");
  const [draftSignLanguageCode, setDraftSignLanguageCode] = useState(signLanguageCode);
  const [draftCaptionLanguageCode, setDraftCaptionLanguageCode] = useState(captionLanguageCode);
  const [draftSpokenLanguageCode, setDraftSpokenLanguageCode] = useState(spokenLanguageCode);
  const [rememberLanguageChoice, setRememberLanguageChoice] = useState(false);
  const [isSavingLanguages, setIsSavingLanguages] = useState(false);
  const [languageSettingsError, setLanguageSettingsError] = useState("");
  const [captionsNeedLanguage, setCaptionsNeedLanguage] = useState(false);
  const [floatingReactions, setFloatingReactions] = useState<FloatingReaction[]>([]);
  const [raisedHands, setRaisedHands] = useState<RaisedHand[]>([]);
  const [seconds, setSeconds] = useState(0);

  // Mount the real keypoint publisher — emits while isSigningActive (continuous mode)
  // or only while a SPACE-key utterance is recording (manual mode).
  useSignKeypointPublisher(isSigningActive, cameraTrack, rawKpRef, frameQueueRef, segmentRecordingRef, signLanguageCode);
  const [spotlightIdentity, setSpotlightIdentity] = useState<string | undefined>(() => (
    parseRoomMetadata(room.metadata).spotlight
  ));
  const [forcedMutedIdentities, setForcedMutedIdentities] = useState<string[]>(() => (
    parseRoomMetadata(room.metadata).forcedMuted ?? []
  ));
  const [roomChatEnabled, setRoomChatEnabled] = useState<boolean | undefined>(() => (
    parseRoomMetadata(room.metadata).chatEnabled
  ));
  const [roomScreenShareEnabled, setRoomScreenShareEnabled] = useState<boolean>(() => (
    parseRoomMetadata(room.metadata).screenShareEnabled ?? true
  ));
  const [roomReactionsEnabled, setRoomReactionsEnabled] = useState<boolean>(() => (
    parseRoomMetadata(room.metadata).reactionsEnabled ?? true
  ));
  const [roomMicEnabled, setRoomMicEnabled] = useState<boolean>(() => (
    parseRoomMetadata(room.metadata).micEnabled ?? true
  ));
  const [roomCameraEnabled, setRoomCameraEnabled] = useState<boolean>(() => (
    parseRoomMetadata(room.metadata).cameraEnabled ?? true
  ));
  const [hostJoinFirst, setHostJoinFirst] = useState<boolean>(() => (
    parseRoomMetadata(room.metadata).hostJoinFirst ?? false
  ));
  // Summary capture indicator (room-metadata driven, visible to everyone) + the host's chosen
  // output language (host-local until enabled).
  const [summaryActive, setSummaryActive] = useState<boolean>(() => (
    parseRoomMetadata(room.metadata).summaryActive ?? false
  ));
  const [summaryLanguage, setSummaryLanguage] = useState<SummaryLanguage>("AR");
  const [isSummaryConfirmOpen, setIsSummaryConfirmOpen] = useState(false);
  // accessType is REST/DB-backed (not in LiveKit metadata); seeded from the meeting
  // detail once it loads, see the effect below.
  const [accessType, setAccessType] = useState<MeetingAccessType>("ADMIT_FIRST");
  const [isMobile, setIsMobile] = useState(
    typeof window !== "undefined" && window.innerWidth <= 900,
  );

  const moreOptionsButtonRef = useRef<HTMLButtonElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const moreOptionsWrapperRef = useRef<HTMLDivElement | null>(null);
  const reactionsWrapperRef = useRef<HTMLDivElement | null>(null);
  const captionsPanelRef = useRef<HTMLDivElement | null>(null);
  const messagesListRef = useRef<HTMLDivElement | null>(null);
  const wasSmallScreenRef = useRef(isMobile);
  const participantsRef = useRef<MeetingParticipantResponse[]>(participants);

  useEffect(() => {
    participantsRef.current = participants;
  }, [participants]);

  const isDimmed = isMobile && (isChatOpen || isParticipantsOpen || isHostControlsOpen);
  const isHost = tokenIsHost || meetingDetail?.host.id === currentUserId;
  const localMetadata = parseParticipantMetadata(localParticipant.metadata);
  const isHandRaised = localMetadata.handRaised ?? false;
  const chatEnabled = roomChatEnabled ?? true;
  // Host moderation toggles only constrain non-hosts; the host is always allowed.
  const screenShareAllowed = isHost || roomScreenShareEnabled;
  const reactionsAllowed = isHost || roomReactionsEnabled;
  const micAllowed = isHost || roomMicEnabled;
  const cameraAllowed = isHost || roomCameraEnabled;
  const isForcedMuted = forcedMutedIdentities.includes(localParticipant.identity);
  const time = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

  useEffect(() => {
    const handleMouseOut = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target && target.hasAttribute && target.hasAttribute("data-tooltip")) {
        target.blur();
      }
    };
    document.addEventListener("mouseout", handleMouseOut);
    return () => document.removeEventListener("mouseout", handleMouseOut);
  }, []);

  useEffect(() => {
    const nextSignLanguageCode = initialSignLanguageCode ?? savedSignLanguageCode ?? "";
    const nextCaptionLanguageCode = initialCaptionLanguageCode ?? savedCaptionLanguageCode ?? "";
    const nextSpokenLanguageCode = initialSpokenLanguageCode ?? savedSpokenLanguageCode ?? "";
    setSignLanguageCode((current) => current || nextSignLanguageCode);
    setCaptionLanguageCode((current) => current || nextCaptionLanguageCode);
    setSpokenLanguageCode((current) => current || nextSpokenLanguageCode);
  }, [
    initialSignLanguageCode,
    initialCaptionLanguageCode,
    initialSpokenLanguageCode,
    savedSignLanguageCode,
    savedCaptionLanguageCode,
    savedSpokenLanguageCode,
  ]);

  useEffect(() => {
    if (!isSettingsOpen) return;
    setDraftSignLanguageCode(signLanguageCode);
    setDraftCaptionLanguageCode(captionLanguageCode);
    setDraftSpokenLanguageCode(spokenLanguageCode);
    setLanguageSettingsError("");
  }, [isSettingsOpen, signLanguageCode, captionLanguageCode, spokenLanguageCode]);

  const updateLocalParticipantLanguageMetadata = useCallback(async (
    nextSignLanguageCode: string,
    nextCaptionLanguageCode: string,
    nextSpokenLanguageCode: string,
  ) => {
    const currentMeta = parseParticipantMetadata(localParticipant.metadata);
    await localParticipant.setMetadata(JSON.stringify({
      ...currentMeta,
      signLanguageCode: nextSignLanguageCode || null,
      captionLanguageCode: nextCaptionLanguageCode || null,
      spokenLanguageCode: nextSpokenLanguageCode || null,
    }));
  }, [localParticipant]);

  // After connecting, reconcile the participant metadata to the languages selected in the
  // green room. The join token already carries the saved prefs; this pushes any pre-join
  // edits that were applied for this session only (not persisted) so the caption agent
  // routes by the right spoken language. Runs once per mount, once the room is connected.
  const didSyncInitialLanguageMeta = useRef(false);
  useEffect(() => {
    if (!room) return;
    const sync = () => {
      if (didSyncInitialLanguageMeta.current) return;
      didSyncInitialLanguageMeta.current = true;
      void updateLocalParticipantLanguageMetadata(
        signLanguageCode,
        captionLanguageCode,
        spokenLanguageCode,
      );
    };
    if (room.state === ConnectionState.Connected) {
      sync();
      return;
    }
    room.on(RoomEvent.Connected, sync);
    return () => {
      room.off(RoomEvent.Connected, sync);
    };
  }, [
    room,
    signLanguageCode,
    captionLanguageCode,
    spokenLanguageCode,
    updateLocalParticipantLanguageMetadata,
  ]);

  const updateRoomMetadata = useCallback(async (next: Partial<RoomMetadata>) => {
    const current = parseRoomMetadata(room.metadata);
    const metadata: RoomMetadata = {
      ...current,
      ...next,
    };
    if (!metadata.spotlight) {
      delete metadata.spotlight;
    }
    if (!metadata.forcedMuted?.length) {
      delete metadata.forcedMuted;
    }
    (Object.keys(metadata) as (keyof RoomMetadata)[]).forEach((key) => {
      if (metadata[key] === undefined) {
        delete metadata[key];
      }
    });
    await meetingService.updateRoomMetadata(meetingCode, JSON.stringify(metadata));
  }, [meetingCode, room.metadata]);

  const { send: sendReactionData } = useDataChannel("reaction", (message) => {
    try {
      const text = new TextDecoder().decode(message.payload);
      const reaction = JSON.parse(text) as ReactionPayload;
      const incoming: FloatingReaction = {
        id: Date.now() + Math.random(),
        emoji: reaction.emoji,
        sender: reaction.senderName || message.from?.name || "Participant",
        left: Math.floor(Math.random() * 80) + 10,
      };
      setFloatingReactions((prev) => [...prev, incoming]);
      window.setTimeout(() => {
        setFloatingReactions((prev) => prev.filter((r) => r.id !== incoming.id));
      }, 3000);
    } catch {
      // Ignore malformed data messages.
    }
  });

  useEffect(() => {
    const id = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    void refreshParticipants();
  }, [livekitParticipants.length, refreshParticipants]);

  // Seed the access policy from the REST meeting detail (it's no longer in LiveKit metadata).
  useEffect(() => {
    if (meetingDetail?.accessType) {
      setAccessType(meetingDetail.accessType);
    }
  }, [meetingDetail?.accessType]);

  useEffect(() => {
    const syncRoomMetadata = () => {
      const metadata = parseRoomMetadata(room.metadata);
      setSpotlightIdentity(metadata.spotlight);
      setForcedMutedIdentities(metadata.forcedMuted ?? []);
      setRoomChatEnabled(metadata.chatEnabled);
      setRoomScreenShareEnabled(metadata.screenShareEnabled ?? true);
      setRoomReactionsEnabled(metadata.reactionsEnabled ?? true);
      setRoomMicEnabled(metadata.micEnabled ?? true);
      setRoomCameraEnabled(metadata.cameraEnabled ?? true);
      setHostJoinFirst(metadata.hostJoinFirst ?? false);
      setSummaryActive(metadata.summaryActive ?? false);
    };

    syncRoomMetadata();
    room.on(RoomEvent.Connected, syncRoomMetadata);
    room.on(RoomEvent.RoomMetadataChanged, syncRoomMetadata);
    return () => {
      room.off(RoomEvent.Connected, syncRoomMetadata);
      room.off(RoomEvent.RoomMetadataChanged, syncRoomMetadata);
    };
  }, [room]);

  // Track who currently has a hand raised (in raise order) so everyone sees a
  // live "✋ Name +N" banner. Driven by participant metadata changes.
  useEffect(() => {
    const isRaised = (p: Participant) =>
      parseParticipantMetadata(p.metadata).handRaised ?? false;

    const toRaisedHand = (p: Participant): RaisedHand => {
      const dbParticipant = participantsRef.current.find((dp) =>
        dp.user.id === Number(p.identity)
      );
      return {
        identity: p.identity,
        name: p.name || dbParticipant?.user.name || "Participant",
        avatarUrl: dbParticipant?.user.avatarUrl ?? null,
      };
    };

    const syncRaisedHands = () => {
      const all: Participant[] = [room.localParticipant, ...room.remoteParticipants.values()];
      setRaisedHands((prev) => {
        const order = new Map(prev.map((h, i) => [h.identity, i]));
        return all
          .filter(isRaised)
          .map(toRaisedHand)
          .sort((a, b) => (order.get(a.identity) ?? Infinity) - (order.get(b.identity) ?? Infinity));
      });
    };

    const handleMetadataChanged = (prevMetadata: string | undefined, participant: Participant) => {
      // Chime on the transition to raised for remote participants (the local raise plays
      // its sound in toggleHandRaise). Derived from prev vs current metadata so it doesn't
      // depend on the setRaisedHands updater (which StrictMode may double-invoke).
      const wasRaised = parseParticipantMetadata(prevMetadata).handRaised ?? false;
      if (!wasRaised && isRaised(participant) && !participant.isLocal) {
        playHandRaiseSound();
      }
      setRaisedHands((prev) => {
        const raised = isRaised(participant);
        const exists = prev.some((h) => h.identity === participant.identity);
        if (raised && !exists) return [...prev, toRaisedHand(participant)];
        if (!raised && exists) return prev.filter((h) => h.identity !== participant.identity);
        return prev;
      });
    };

    const handleDisconnected = (participant: Participant) => {
      setRaisedHands((prev) => prev.filter((h) => h.identity !== participant.identity));
    };

    syncRaisedHands();
    room.on(RoomEvent.ParticipantMetadataChanged, handleMetadataChanged);
    room.on(RoomEvent.ParticipantDisconnected, handleDisconnected);
    room.on(RoomEvent.Connected, syncRaisedHands);
    return () => {
      room.off(RoomEvent.ParticipantMetadataChanged, handleMetadataChanged);
      room.off(RoomEvent.ParticipantDisconnected, handleDisconnected);
      room.off(RoomEvent.Connected, syncRaisedHands);
    };
  }, [room]);

  useEffect(() => {
    if (micAllowed && !isForcedMuted) return;
    if (!localParticipant.isMicrophoneEnabled) return;
    void localParticipant.setMicrophoneEnabled(false);
  }, [isForcedMuted, micAllowed, isMicrophoneEnabled, localParticipant]);

  useEffect(() => {
    if (cameraAllowed || !localParticipant.isCameraEnabled) return;
    void localParticipant.setCameraEnabled(false);
  }, [cameraAllowed, isCameraEnabled, localParticipant]);

  useEffect(() => {
    if (screenShareAllowed || !localParticipant.isScreenShareEnabled) return;
    void localParticipant.setScreenShareEnabled(false);
  }, [screenShareAllowed, isScreenShareEnabled, localParticipant]);

  useEffect(() => {
    const el = messagesListRef.current;
    if (!isChatOpen || !el) return;
    el.scrollTop = el.scrollHeight;
  }, [chatMessages, isChatOpen]);

  useEffect(() => {
    if (!isMenuOpen && !isReactionsOpen) return;

    const onClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        isMenuOpen &&
        moreOptionsWrapperRef.current &&
        !moreOptionsWrapperRef.current.contains(target)
      ) {
        setIsMenuOpen(false);
      }
      if (
        isReactionsOpen &&
        reactionsWrapperRef.current &&
        !reactionsWrapperRef.current.contains(target)
      ) {
        setIsReactionsOpen(false);
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsMenuOpen(false);
        setIsReactionsOpen(false);
      }
    };

    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [isMenuOpen, isReactionsOpen]);

  useEffect(() => {
    let resizeTimer: number | undefined;
    const onResize = () => {
      const nextIsMobile = window.innerWidth <= 900;
      const wasSmallScreen = wasSmallScreenRef.current;
      setIsMobile(nextIsMobile);

      document.body.classList.add("resize-animation-stopper");
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        document.body.classList.remove("resize-animation-stopper");
      }, 400);

      if (nextIsMobile && !wasSmallScreen && (isChatOpen || isParticipantsOpen)) {
        setIsParticipantsOpen(false);
        setIsChatOpen(false);
      }
      wasSmallScreenRef.current = nextIsMobile;
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [isChatOpen, isParticipantsOpen]);

  const toggleMic = useCallback(() => {
    if (isForcedMuted || !micAllowed) return;
    void localParticipant.setMicrophoneEnabled(!localParticipant.isMicrophoneEnabled);
  }, [isForcedMuted, micAllowed, localParticipant]);

  const toggleCam = useCallback(() => {
    if (!cameraAllowed) return;
    void localParticipant.setCameraEnabled(!localParticipant.isCameraEnabled);
  }, [cameraAllowed, localParticipant]);

  const toggleScreenShare = useCallback(() => {
    if (!screenShareAllowed) return;
    void localParticipant.setScreenShareEnabled(!localParticipant.isScreenShareEnabled);
  }, [localParticipant, screenShareAllowed]);

  const toggleHandRaise = useCallback(() => {
    const currentMeta = parseParticipantMetadata(localParticipant.metadata);
    const nextRaised = !(currentMeta.handRaised ?? false);
    if (nextRaised) playHandRaiseSound();
    void localParticipant.setMetadata(JSON.stringify({
      ...currentMeta,
      handRaised: nextRaised,
      signLanguageCode: signLanguageCode || null,
      captionLanguageCode: captionLanguageCode || null,
      spokenLanguageCode: spokenLanguageCode || null,
    }));
  }, [localParticipant, signLanguageCode, captionLanguageCode, spokenLanguageCode]);

  const openLanguageSettings = useCallback((requiresCaptionLanguage = false) => {
    setDraftSignLanguageCode(signLanguageCode);
    setDraftCaptionLanguageCode(captionLanguageCode);
    setDraftSpokenLanguageCode(spokenLanguageCode);
    setCaptionsNeedLanguage(requiresCaptionLanguage);
    setLanguageSettingsError("");
    setIsSettingsOpen(true);
  }, [signLanguageCode, captionLanguageCode, spokenLanguageCode]);

  const applyLanguageSettings = useCallback(async () => {
    // Spoken and caption are required; sign stays optional.
    if (!draftSpokenLanguageCode) {
      setLanguageSettingsError("Choose the language you speak.");
      return;
    }
    if (!draftCaptionLanguageCode) {
      setLanguageSettingsError("Choose a caption language.");
      return;
    }

    setIsSavingLanguages(true);
    setLanguageSettingsError("");

    try {
      let nextSignLanguageCode = draftSignLanguageCode;
      let nextCaptionLanguageCode = draftCaptionLanguageCode;
      let nextSpokenLanguageCode = draftSpokenLanguageCode;

      if (rememberLanguageChoice) {
        const updatedUser = await userService.updateLanguagePreferences({
          signLanguageCode: draftSignLanguageCode || null,
          captionLanguageCode: draftCaptionLanguageCode || null,
          spokenLanguageCode: draftSpokenLanguageCode || null,
        });
        nextSignLanguageCode = updatedUser.preferredSignLanguage?.code ?? "";
        nextCaptionLanguageCode = updatedUser.preferredCaptionLanguage?.code ?? "";
        nextSpokenLanguageCode = updatedUser.preferredSpokenLanguage?.code ?? "";
      }

      setSignLanguageCode(nextSignLanguageCode);
      setCaptionLanguageCode(nextCaptionLanguageCode);
      setSpokenLanguageCode(nextSpokenLanguageCode);
      await updateLocalParticipantLanguageMetadata(
        nextSignLanguageCode,
        nextCaptionLanguageCode,
        nextSpokenLanguageCode,
      );

      if (captionsNeedLanguage && nextCaptionLanguageCode) {
        setIsCaptionsOpen(true);
      }

      setCaptionsNeedLanguage(false);
      setIsSettingsOpen(false);
    } catch (error) {
      console.error("Failed to update meeting language settings:", error);
      setLanguageSettingsError((error as Error).message || "Could not update language settings.");
    } finally {
      setIsSavingLanguages(false);
    }
  }, [
    captionsNeedLanguage,
    draftSignLanguageCode,
    draftCaptionLanguageCode,
    draftSpokenLanguageCode,
    rememberLanguageChoice,
    updateLocalParticipantLanguageMetadata,
  ]);

  const toggleCaptions = useCallback((open: boolean) => {
    // captionLanguageCode is required at registration, so the panel can open directly.
    setIsCaptionsOpen(open);
  }, []);

  // ── Sign language toggle ────────────────────────────────────────────────────
  // 1. Flips isSigningActive (which gates useSignKeypointPublisher).
  // 2. Opens the local captions panel (and forces camera on, since the AI needs to see the signer).
  // 3. Broadcasts signing-ctrl to all room participants so everyone's panel opens.
  const SIGNING_CTRL_TOPIC = "signing-ctrl";
  const toggleSigning = useCallback(() => {
    const next = !isSigningActive;
    setIsSigningActive(next);
    setIsCaptionsOpen(next || isCaptionsOpen); // open on start, leave on stop
    if (next && cameraAllowed && !localParticipant.isCameraEnabled) {
      // Camera is required for sign-language recognition — turn it on automatically.
      void localParticipant.setCameraEnabled(true);
    }
    const payload = JSON.stringify({
      action: next ? "start" : "stop",
      signerIdentity: localParticipant.identity,
      signLanguageCode: next ? (signLanguageCode || "ArSL") : null,
    });
    void room.localParticipant.publishData(
      new TextEncoder().encode(payload),
      { reliable: true, topic: SIGNING_CTRL_TOPIC },
    );
  }, [isSigningActive, isCaptionsOpen, cameraAllowed, localParticipant, room, signLanguageCode]);

  // Listen for signing-ctrl broadcasts from other participants — auto-open captions.
  useEffect(() => {
    if (!room) return undefined;
    const handle = (
      payload: Uint8Array,
      _p?: Participant,
      _k?: unknown,
      topic?: string,
    ) => {
      if (topic !== SIGNING_CTRL_TOPIC) return;
      try {
        const msg = JSON.parse(new TextDecoder().decode(payload)) as {
          action: "start" | "stop";
          signerIdentity: string;
        };
        if (msg.action === "start") {
          // A remote signer started — open captions for this user automatically.
          setIsCaptionsOpen(true);
        }
        // "stop" — leave the panel open; the user can close it manually.
      } catch {
        // ignore malformed
      }
    };
    room.on(RoomEvent.DataReceived, handle);
    return () => { room.off(RoomEvent.DataReceived, handle); };
  }, [room]);

  // Publish a per-user "captions open" flag in our LiveKit metadata. The agent reads it to
  // deliver caption data only to participants who actually have the panel open (targeted
  // publish_data), instead of broadcasting transcriptions to everyone.
  const setLocalCaptionsOpen = useCallback(async (open: boolean) => {
    const currentMeta = parseParticipantMetadata(localParticipant.metadata);
    await localParticipant.setMetadata(JSON.stringify({ ...currentMeta, captionsOpen: open }));
  }, [localParticipant]);

  useEffect(() => {
    void setLocalCaptionsOpen(isCaptionsOpen);
  }, [isCaptionsOpen, setLocalCaptionsOpen]);

  // Signal caption demand to the backend while the panel is open: the agent only runs ASR
  // when at least one participant is watching. Unsubscribe on close/leave (cleanup); the
  // backend also drops us on STOMP disconnect, so a hard tab-close can't pin captions on.
  useEffect(() => {
    if (!isCaptionsOpen) return;
    stompService.subscribeCaptions(meetingCode);
    return () => {
      stompService.unsubscribeCaptions(meetingCode);
    };
  }, [isCaptionsOpen, meetingCode]);

  const handleSendReaction = useCallback((emoji: string) => {
    if (!reactionsAllowed) return;

    const newReaction: FloatingReaction = {
      id: Date.now(),
      emoji,
      sender: displayName,
      left: Math.floor(Math.random() * 80) + 10,
    };

    setFloatingReactions((prev) => [...prev, newReaction]);
    setIsReactionsOpen(false);
    window.setTimeout(() => {
      setFloatingReactions((prev) => prev.filter((r) => r.id !== newReaction.id));
    }, 3000);

    const payload = JSON.stringify({ emoji, senderName: displayName });
    void sendReactionData(new TextEncoder().encode(payload), { reliable: true });
  }, [reactionsAllowed, displayName, sendReactionData]);

  const leaveMeeting = useCallback(() => {
    playLeaveSound();
    room.disconnect();
    navigate("/home");
  }, [navigate, room]);

  const endMeetingForAll = useCallback(async () => {
    try {
      await meetingService.endMeeting(meetingCode);
      playLeaveSound();
      room.disconnect();
      onEnded();
    } catch (error) {
      console.error("Failed to end meeting:", error);
    }
  }, [meetingCode, onEnded, room]);

  const sendMessage = useCallback(() => {
    const text = chatInput.trim();
    if (!text || (!chatEnabled && !isHost)) return;
    sendChatMessage(text);
    setChatInput("");
  }, [chatEnabled, isHost, chatInput, sendChatMessage]);

  const toggleChat = useCallback(() => {
    setIsChatOpen((v) => !v);
    setIsParticipantsOpen(false);
    setIsHostControlsOpen(false);
  }, []);

  const toggleParticipants = useCallback(() => {
    setIsParticipantsOpen((v) => !v);
    setIsChatOpen(false);
    setIsHostControlsOpen(false);
  }, []);

  const toggleHostControls = useCallback(() => {
    setIsHostControlsOpen((v) => !v);
    setIsChatOpen(false);
    setIsParticipantsOpen(false);
  }, []);

  const handleHostControlsUpdate = useCallback((next: Partial<RoomMetadata>) => {
    if (next.screenShareEnabled !== undefined) setRoomScreenShareEnabled(next.screenShareEnabled);
    if (next.reactionsEnabled !== undefined) setRoomReactionsEnabled(next.reactionsEnabled);
    if (next.micEnabled !== undefined) setRoomMicEnabled(next.micEnabled);
    if (next.cameraEnabled !== undefined) setRoomCameraEnabled(next.cameraEnabled);
    if (next.chatEnabled !== undefined) setRoomChatEnabled(next.chatEnabled);
    if (next.hostJoinFirst !== undefined) setHostJoinFirst(next.hostJoinFirst);
    void updateRoomMetadata(next);
  }, [updateRoomMetadata]);

  const handleSummaryToggle = useCallback(async (enabled: boolean) => {
    if (enabled) {
      setIsSummaryConfirmOpen(true);
    } else {
      setSummaryActive(false);
      try {
        await meetingService.disableSummary(meetingCode);
      } catch {
        setSummaryActive(true);
      }
    }
  }, [meetingCode]);

  const handleConfirmSummaryEnable = useCallback(async () => {
    setIsSummaryConfirmOpen(false);
    setSummaryActive(true); // optimistic
    try {
      await meetingService.enableSummary(meetingCode, summaryLanguage);
    } catch {
      setSummaryActive(false);
    }
  }, [meetingCode, summaryLanguage]);

  const handleSummaryLanguageChange = useCallback((lang: SummaryLanguage) => {
    setSummaryLanguage(lang);
  }, []);

  // Access policy lives in the DB (not LiveKit metadata): hit the dedicated endpoint.
  // Switching to OPEN auto-admits everyone waiting server-side, so refresh the list.
  const handleAccessTypeChange = useCallback(async (next: MeetingAccessType) => {
    setAccessType(next);
    await meetingService.setAccessType(meetingCode, next);
    if (next === "OPEN") {
      await refreshParticipants();
    }
  }, [meetingCode, refreshParticipants]);

  const admitWaitingParticipant = useCallback(async (userId: number, admit: boolean) => {
    await meetingService.resolveKnock(meetingCode, userId, admit);
    await refreshParticipants();
  }, [meetingCode, refreshParticipants]);

  // Resolve the whole waiting room in one request (replaces per-waiter fan-out).
  const resolveAllWaitingParticipants = useCallback(async (admit: boolean) => {
    await meetingService.resolveAllKnocks(meetingCode, admit);
    await refreshParticipants();
  }, [meetingCode, refreshParticipants]);

  const kickParticipant = useCallback(async (userId: number) => {
    await meetingService.kickParticipant(meetingCode, userId);
    await refreshParticipants();
  }, [meetingCode, refreshParticipants]);

  const muteParticipantMic = useCallback(async (userId: number, muted: boolean) => {
    const participant = livekitParticipants.find((p) => Number(p.identity) === userId);
    const publication = participant?.getTrackPublication(Track.Source.Microphone);
    if (publication?.trackSid) {
      await meetingService.muteParticipant(meetingCode, userId, publication.trackSid, muted);
    }

    const identity = String(userId);
    const nextForcedMuted = muted
      ? Array.from(new Set([...forcedMutedIdentities, identity]))
      : forcedMutedIdentities.filter((item) => item !== identity);
    setForcedMutedIdentities(nextForcedMuted);
    await updateRoomMetadata({ forcedMuted: nextForcedMuted });
  }, [forcedMutedIdentities, livekitParticipants, meetingCode, updateRoomMetadata]);

  const spotlightParticipant = useCallback(async (identity: string) => {
    await updateRoomMetadata({ spotlight: identity });
    setSpotlightIdentity(identity);
  }, [updateRoomMetadata]);

  const clearSpotlight = useCallback(async () => {
    await updateRoomMetadata({ spotlight: undefined });
    setSpotlightIdentity(undefined);
  }, [updateRoomMetadata]);

  return (
    <div className={styles["app-container"]}>
      <RoomAudioRenderer />

      <div className={styles["reactions-overlay"]}>
        {floatingReactions.map((reaction) => (
          <div
            key={reaction.id}
            className={styles["floating-reaction"]}
            style={{ left: `${reaction.left}%` }}
          >
            <div className={styles["reaction-emoji"]}>{reaction.emoji}</div>
            <div className={styles["reaction-sender"]}>{reaction.sender}</div>
          </div>
        ))}
      </div>

      <MeetingTopBar
        time={time}
        meetingCode={meetingCode}
        title={meetingDetail?.title || "Meeting"}
        participantCount={humanParticipants.length}
        onParticipantsClick={toggleParticipants}
        isHost={Boolean(isHost)}
        waitingParticipants={waitingParticipants}
        onAdmitParticipant={admitWaitingParticipant}
        onResolveAll={resolveAllWaitingParticipants}
        raisedHands={raisedHands}
        summaryActive={summaryActive}
      />

      <div className={styles["main-content"]}>
        <MeetingStage
          isDimmed={Boolean(isDimmed)}
          isCaptionsOpen={isCaptionsOpen}
          captionsPanelRef={captionsPanelRef}
          spotlightIdentity={spotlightIdentity}
          participants={participants}
          localIdentity={localParticipant.identity}
          isSegmentRecording={isSegmentRecording}
        />

        <MeetingSidebar
          isParticipantsOpen={isParticipantsOpen}
          closeParticipants={() => setIsParticipantsOpen(false)}
          isChatOpen={isChatOpen}
          closeChat={() => setIsChatOpen(false)}
          currentUserId={currentUserId}
          participants={participants}
          localParticipant={localParticipant as LocalParticipant}
          remoteParticipants={remoteParticipants}
          isHost={Boolean(isHost)}
          spotlightIdentity={spotlightIdentity}
          forcedMutedIdentities={forcedMutedIdentities}
          onAdmitParticipant={admitWaitingParticipant}
          onResolveAll={resolveAllWaitingParticipants}
          onKickParticipant={kickParticipant}
          onMuteParticipantMic={muteParticipantMic}
          onSpotlightParticipant={spotlightParticipant}
          onClearSpotlight={clearSpotlight}
          messages={chatMessages}
          chatInput={chatInput}
          setChatInput={setChatInput}
          sendMessage={sendMessage}
          messagesListRef={messagesListRef}
          chatEnabled={chatEnabled}
          onToggleChatEnabled={(enabled: boolean) => updateRoomMetadata({ chatEnabled: enabled })}
        />

        {isHost && (
          <HostControlsSidebar
            isOpen={isHostControlsOpen}
            onClose={() => setIsHostControlsOpen(false)}
            screenShareEnabled={roomScreenShareEnabled}
            reactionsEnabled={roomReactionsEnabled}
            micEnabled={roomMicEnabled}
            cameraEnabled={roomCameraEnabled}
            chatEnabled={chatEnabled}
            hostJoinFirst={hostJoinFirst}
            accessType={accessType}
            summaryEnabled={summaryActive}
            summaryLanguage={summaryLanguage}
            onUpdate={handleHostControlsUpdate}
            onAccessTypeChange={handleAccessTypeChange}
            onSummaryToggle={handleSummaryToggle}
            onSummaryLanguageChange={handleSummaryLanguageChange}
          />
        )}
      </div>

      <MeetingControlBar
        meetingCode={meetingCode}
        isMicOn={isMicrophoneEnabled}
        toggleMic={toggleMic}
        isMicLocked={isForcedMuted || !micAllowed}
        isCamOn={isCameraEnabled}
        toggleCam={toggleCam}
        isCamLocked={!cameraAllowed}
        isScreenSharing={isScreenShareEnabled}
        toggleScreenShare={toggleScreenShare}
        canShareScreen={screenShareAllowed}
        canReact={reactionsAllowed}
        isHandRaised={isHandRaised}
        setIsHandRaised={toggleHandRaise}
        isReactionsOpen={isReactionsOpen}
        setIsReactionsOpen={setIsReactionsOpen}
        isCaptionsOpen={isCaptionsOpen}
        setIsCaptionsOpen={toggleCaptions}
        isSettingsOpen={isSettingsOpen}
        setIsSettingsOpen={(open) => {
          if (open) {
            openLanguageSettings(false);
          } else {
            setIsSettingsOpen(false);
          }
        }}
        isSigningActive={isSigningActive}
        isSigningReady={isMediaPipeReady}
        onToggleSigning={toggleSigning}
        isMenuOpen={isMenuOpen}
        toggleMenu={(e) => {
          e.stopPropagation();
          setIsMenuOpen((v) => !v);
        }}
        closeMenu={() => setIsMenuOpen(false)}
        isParticipantsOpen={isParticipantsOpen}
        toggleParticipants={toggleParticipants}
        isChatOpen={isChatOpen}
        toggleChat={toggleChat}
        isHostControlsOpen={isHostControlsOpen}
        toggleHostControls={toggleHostControls}
        chatEnabled={chatEnabled}
        endMeeting={endMeetingForAll}
        leaveMeeting={leaveMeeting}
        isHost={Boolean(isHost)}
        moreOptionsWrapperRef={moreOptionsWrapperRef}
        moreOptionsButtonRef={moreOptionsButtonRef}
        moreMenuRef={moreMenuRef}
        reactionsWrapperRef={reactionsWrapperRef}
        onSendReaction={handleSendReaction}
      />

      <MeetingLanguageSettingsModal
        isOpen={isSettingsOpen}
        signLanguageCode={draftSignLanguageCode}
        captionLanguageCode={draftCaptionLanguageCode}
        spokenLanguageCode={draftSpokenLanguageCode}
        rememberChoice={rememberLanguageChoice}
        isSaving={isSavingLanguages}
        error={languageSettingsError}
        requiresCaptionLanguage={captionsNeedLanguage}
        onClose={() => {
          setIsSettingsOpen(false);
          setCaptionsNeedLanguage(false);
          setLanguageSettingsError("");
        }}
        onSave={applyLanguageSettings}
        onSignLanguageChange={setDraftSignLanguageCode}
        onCaptionLanguageChange={setDraftCaptionLanguageCode}
        onSpokenLanguageChange={setDraftSpokenLanguageCode}
        onRememberChoiceChange={setRememberLanguageChoice}
      />

      {isSummaryConfirmOpen && (
        <div className={styles["settings-backdrop"]}>
          <div className={styles["settings-modal"]}>
            <div className={styles["settings-modal-header"]}>
              <h2>Enable AI Summary?</h2>
            </div>
            <p style={{ color: "var(--g-200)", fontSize: "14px", lineHeight: "1.5", margin: 0 }}>
              Captions and chat from all participants will be captured and summarized after the meeting ends. Everyone will see a capture indicator, and attendees will be emailed when the summary is ready.
            </p>
            <div className={styles["settings-actions"]}>
              <button
                className={`${styles["settings-button"]} ${styles.secondary}`}
                onClick={() => setIsSummaryConfirmOpen(false)}
              >
                Cancel
              </button>
              <button
                className={`${styles["settings-button"]} ${styles.primary}`}
                onClick={handleConfirmSummaryEnable}
              >
                Enable
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function MeetingRoom() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const routeState = (location.state ?? {}) as MeetingRouteState;
  const meetingCode = code || "";
  const initialMicOn = routeState.micOn ?? false;
  const initialCamOn = routeState.camOn ?? false;

  const livekitUrl = routeState.livekitUrl ?? "";
  const livekitToken = routeState.livekitToken ?? "";
  const isHost = routeState.isHost ?? false;
  const signLanguageCode = routeState.signLanguageCode ?? null;
  const captionLanguageCode = routeState.captionLanguageCode ?? null;
  const spokenLanguageCode = routeState.spokenLanguageCode ?? null;

  const [bootstrapState, setBootstrapState] = useState<MeetingBootstrapState>("initializing");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [redirectCountdown, setRedirectCountdown] = useState(3);
  const hasConnectedRef = useRef(false);

  useEffect(() => {
    // Missing code is derived from the route and handled at render time (below), so no
    // state update is needed here.
    if (!meetingCode) return;

    // A fresh in-app navigation from the green room marks this meeting code (in memory).
    // A page reload (or direct URL / new tab) loses that marker AND, with BrowserRouter,
    // would otherwise restore a stale token from history.state and flash "Meeting Ended".
    // Either way, route back through the green room to re-acquire a fresh token (sticky
    // admit re-admits instantly) and reconfigure mic/camera before joining.
    const isFreshJoin = consumeFreshMeetingNavigation(meetingCode);
    if (!isFreshJoin || !routeState.livekitToken || !routeState.livekitUrl) {
      navigate(`/join/${meetingCode}`, { replace: true });
      return;
    }

    // One-time bootstrap: consumeFreshMeetingNavigation has side effects (it clears an
    // in-memory marker) so this gate must run in an effect, not during render. The state
    // transition to "ready" is the intended result of that check.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBootstrapState("ready");
  }, [meetingCode, navigate, routeState.livekitToken, routeState.livekitUrl]);

  useEffect(() => {
    if (bootstrapState !== "ended") return;
    const interval = window.setInterval(() => {
      setRedirectCountdown((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          navigate("/home");
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [bootstrapState, navigate]);

  const handleDisconnected = useCallback((reason?: DisconnectReason) => {
    console.log("[MeetingRoom] LiveKit disconnected:", reason);
    // Ignore client-initiated disconnects: leaving (handled by leaveMeeting/endMeeting,
    // which navigate away) and React StrictMode's dev remount both report CLIENT_INITIATED.
    // Only a server-side teardown (room deleted, kicked, shutdown) should show "Meeting Ended".
    if (hasConnectedRef.current && reason !== DisconnectReason.CLIENT_INITIATED) {
      setBootstrapState("ended");
    }
  }, []);

  if (!meetingCode) {
    return (
      <div style={{ display: "flex", flexDirection: "column", height: "100vh", justifyContent: "center", alignItems: "center", color: "#ff4d4d", fontSize: "20px" }}>
        <h2>Error Join Meeting</h2>
        <p>Meeting code is missing.</p>
        <button onClick={() => navigate("/home")} style={{ marginTop: "20px", padding: "10px 20px", borderRadius: "8px", cursor: "pointer" }}>
          Back to Dashboard
        </button>
      </div>
    );
  }

  if (bootstrapState === "initializing") {
    return (
      <div style={{ display: "flex", height: "100vh", justifyContent: "center", alignItems: "center", color: "#fff", fontSize: "20px" }}>
        Connecting to meeting...
      </div>
    );
  }

  if (bootstrapState === "error") {
    return (
      <div style={{ display: "flex", flexDirection: "column", height: "100vh", justifyContent: "center", alignItems: "center", color: "#ff4d4d", fontSize: "20px" }}>
        <h2>Error Join Meeting</h2>
        <p>{errorMsg}</p>
        <button onClick={() => navigate(`/join/${meetingCode}`)} style={{ marginTop: "20px", padding: "10px 20px", borderRadius: "8px", cursor: "pointer" }}>
          Back to Lobby
        </button>
      </div>
    );
  }

  if (bootstrapState === "ended") {
    return (
      <div style={{
        display: "flex", flexDirection: "column", height: "100vh",
        justifyContent: "center", alignItems: "center",
        background: "linear-gradient(135deg, #0f0f1a 0%, #1a1a2e 100%)",
        color: "#fff", gap: "16px", textAlign: "center", padding: "24px"
      }}>
        <div style={{ fontSize: "48px" }}>Meeting Ended</div>
        <h2 style={{ fontSize: "24px", fontWeight: 600, margin: 0 }}>Meeting Ended</h2>
        <p style={{ color: "#888", margin: 0 }}>You have been disconnected from the meeting.</p>
        <p style={{ color: "#666", fontSize: "14px" }}>
          Redirecting to dashboard in <strong style={{ color: "#a78bfa" }}>{redirectCountdown}</strong>s...
        </p>
        <button
          onClick={() => navigate("/home")}
          style={{
            marginTop: "8px", padding: "10px 28px", borderRadius: "8px",
            cursor: "pointer", background: "#7c5cfc", color: "white",
            border: "none", fontSize: "15px", fontWeight: 500
          }}
        >
          Back to Dashboard
        </button>
      </div>
    );
  }

  return (
    <LiveKitRoom
      serverUrl={livekitUrl}
      token={livekitToken}
      connect
      audio={initialMicOn}
      video={initialCamOn}
      options={{
        adaptiveStream: true,
        dynacast: true,
        // Release the mic device on mute so the browser/OS "microphone in use"
        // indicator turns off (it's re-acquired on unmute; permission persists).
        publishDefaults: {
          stopMicTrackOnMute: true,
        },
        // Start on the devices the user picked in the lobby (persisted across pages).
        audioCaptureDefaults: {
          deviceId: getPreferredAudioInput(),
        },
        videoCaptureDefaults: {
          deviceId: getPreferredVideoInput(),
          resolution: VideoPresets.h720.resolution,
        },
        audioOutput: {
          deviceId: getPreferredAudioOutput(),
        },
      }}
      onConnected={() => {
        hasConnectedRef.current = true;
        playJoinSound();
      }}
      onDisconnected={handleDisconnected}
      onError={(error) => {
        console.error("[MeetingRoom] LiveKit error:", error);
        setErrorMsg(error.message);
        setBootstrapState("error");
      }}
    >
      <MeetingRoomInner
        meetingCode={meetingCode}
        tokenIsHost={isHost}
        initialSignLanguageCode={signLanguageCode}
        initialCaptionLanguageCode={captionLanguageCode}
        initialSpokenLanguageCode={spokenLanguageCode}
        onEnded={() => setBootstrapState("ended")}
      />
    </LiveKitRoom>
  );
}
