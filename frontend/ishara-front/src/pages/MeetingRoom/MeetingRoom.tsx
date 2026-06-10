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
  LocalParticipant,
  RemoteParticipant,
  RoomEvent,
  Track,
  VideoPresets,
  type DisconnectReason,
} from "livekit-client";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import styles from "./MeetingRoom.module.css";

import MeetingStage from "./components/MeetingStage/MeetingStage";
import MeetingSidebar from "./components/MeetingSidebar/MeetingSidebar";
import MeetingControlBar from "./components/MeetingControlBar/MeetingControlBar";
import { authService } from "../../services/auth.service";
import { livekitService } from "../../services/livekit.service";
import { meetingService } from "../../services/meeting.service";
import { stompService } from "../../services/stomp.service";
import { userService } from "../../services/user.service";
import { useLanguages } from "../../contexts/LanguageContext";
import {
  parseParticipantMetadata,
  parseRoomMetadata,
  type ReactionPayload,
} from "../../utils/livekitMetadata";
import type {
  ChatMessageResponse,
  MeetingDetailResponse,
  MeetingParticipantResponse,
} from "../../types/meeting.types";

type MeetingBootstrapState = "initializing" | "ready" | "error" | "ended";

type FloatingReaction = {
  id: number;
  emoji: string;
  sender: string;
  left: number;
};

type MeetingRouteState = {
  userName?: string;
  micOn?: boolean;
  camOn?: boolean;
  livekitToken?: string;
  livekitUrl?: string;
  isHost?: boolean;
  signLanguageCode?: string | null;
  captionLanguageCode?: string | null;
};

function useMeetingBackendState(meetingCode: string) {
  const [meetingDetail, setMeetingDetail] = useState<MeetingDetailResponse | null>(null);
  const [participants, setParticipants] = useState<MeetingParticipantResponse[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessageResponse[]>([]);
  const [currentUserId, setCurrentUserId] = useState<number | null>(null);
  const [displayName, setDisplayName] = useState("User");
  const [savedSignLanguageCode, setSavedSignLanguageCode] = useState<string | null>(null);
  const [savedCaptionLanguageCode, setSavedCaptionLanguageCode] = useState<string | null>(null);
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

  const updateParticipant = useCallback((participant: MeetingParticipantResponse) => {
    setParticipants((prev) => {
      const next = prev.filter((p) => p.participantId !== participant.participantId);
      return [...next, participant];
    });
  }, []);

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
        setMeetingDetail(detail);
        setParticipants(detail.participants);
        setChatMessages(chat);

        const jwtToken = localStorage.getItem("accessToken");
        if (!jwtToken) return;

        stompService.connect(
          jwtToken,
          () => {
            if (!active) return;
            eventSubRef.current = stompService.subscribeMeetingEvents(meetingCode, (event) => {
              if (event.data && event.type === "PARTICIPANT_WAITING") {
                const waiting = event.data as MeetingParticipantResponse;
                updateParticipant(waiting);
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
  }, [meetingCode, updateParticipant]);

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
    refreshParticipants,
    sendChatMessage,
  };
}

type MeetingLanguageSettingsProps = {
  isOpen: boolean;
  signLanguageCode: string;
  captionLanguageCode: string;
  rememberChoice: boolean;
  isSaving: boolean;
  error: string;
  requiresCaptionLanguage: boolean;
  onClose: () => void;
  onSave: () => void;
  onSignLanguageChange: (code: string) => void;
  onCaptionLanguageChange: (code: string) => void;
  onRememberChoiceChange: (remember: boolean) => void;
};

function MeetingLanguageSettingsModal({
  isOpen,
  signLanguageCode,
  captionLanguageCode,
  rememberChoice,
  isSaving,
  error,
  requiresCaptionLanguage,
  onClose,
  onSave,
  onSignLanguageChange,
  onCaptionLanguageChange,
  onRememberChoiceChange,
}: MeetingLanguageSettingsProps) {
  const { signLanguages, captionLanguages, isLoading } = useLanguages();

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
          <label htmlFor="meetingCaptionLanguage">Caption language</label>
          <select
            id="meetingCaptionLanguage"
            value={captionLanguageCode}
            disabled={isLoading || isSaving}
            onChange={(event) => onCaptionLanguageChange(event.target.value)}
          >
            <option value="">Not selected</option>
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
            disabled={isSaving || isLoading}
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
  routeDisplayName,
  tokenIsHost,
  initialSignLanguageCode,
  initialCaptionLanguageCode,
  onEnded,
}: {
  meetingCode: string;
  routeDisplayName: string;
  tokenIsHost: boolean;
  initialSignLanguageCode?: string | null;
  initialCaptionLanguageCode?: string | null;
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
    refreshParticipants,
    sendChatMessage,
  } = useMeetingBackendState(meetingCode);

  const displayName = backendDisplayName || routeDisplayName;
  const remoteParticipants = useMemo(
    () => livekitParticipants.filter((p): p is RemoteParticipant => p instanceof RemoteParticipant),
    [livekitParticipants],
  );

  const [chatInput, setChatInput] = useState("");
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isCaptionsOpen, setIsCaptionsOpen] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isParticipantsOpen, setIsParticipantsOpen] = useState(false);
  const [isReactionsOpen, setIsReactionsOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [signLanguageCode, setSignLanguageCode] = useState(initialSignLanguageCode ?? "");
  const [captionLanguageCode, setCaptionLanguageCode] = useState(initialCaptionLanguageCode ?? "");
  const [draftSignLanguageCode, setDraftSignLanguageCode] = useState(signLanguageCode);
  const [draftCaptionLanguageCode, setDraftCaptionLanguageCode] = useState(captionLanguageCode);
  const [rememberLanguageChoice, setRememberLanguageChoice] = useState(false);
  const [isSavingLanguages, setIsSavingLanguages] = useState(false);
  const [languageSettingsError, setLanguageSettingsError] = useState("");
  const [captionsNeedLanguage, setCaptionsNeedLanguage] = useState(false);
  const [floatingReactions, setFloatingReactions] = useState<FloatingReaction[]>([]);
  const [seconds, setSeconds] = useState(0);
  const [spotlightIdentity, setSpotlightIdentity] = useState<string | undefined>(() => (
    parseRoomMetadata(room.metadata).spotlight
  ));
  const [forcedMutedIdentities, setForcedMutedIdentities] = useState<string[]>(() => (
    parseRoomMetadata(room.metadata).forcedMuted ?? []
  ));
  const [roomChatEnabled, setRoomChatEnabled] = useState<boolean | undefined>(() => (
    parseRoomMetadata(room.metadata).chatEnabled
  ));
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

  const isDimmed = isMobile && (isChatOpen || isParticipantsOpen);
  const isHost = tokenIsHost || meetingDetail?.host.id === currentUserId;
  const localMetadata = parseParticipantMetadata(localParticipant.metadata);
  const isHandRaised = localMetadata.handRaised ?? false;
  const meetingSettings = meetingDetail?.settings;
  const chatEnabled = roomChatEnabled ?? (meetingSettings?.chatEnabled === true);
  const screenShareEnabled = meetingSettings?.screenShareEnabled === true;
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
    setSignLanguageCode((current) => current || nextSignLanguageCode);
    setCaptionLanguageCode((current) => current || nextCaptionLanguageCode);
  }, [
    initialSignLanguageCode,
    initialCaptionLanguageCode,
    savedSignLanguageCode,
    savedCaptionLanguageCode,
  ]);

  useEffect(() => {
    if (!isSettingsOpen) return;
    setDraftSignLanguageCode(signLanguageCode);
    setDraftCaptionLanguageCode(captionLanguageCode);
    setLanguageSettingsError("");
  }, [isSettingsOpen, signLanguageCode, captionLanguageCode]);

  const updateLocalParticipantLanguageMetadata = useCallback(async (
    nextSignLanguageCode: string,
    nextCaptionLanguageCode: string,
  ) => {
    const currentMeta = parseParticipantMetadata(localParticipant.metadata);
    await localParticipant.setMetadata(JSON.stringify({
      ...currentMeta,
      signLanguageCode: nextSignLanguageCode || null,
      captionLanguageCode: nextCaptionLanguageCode || null,
    }));
  }, [localParticipant]);

  const updateRoomMetadata = useCallback(async (next: {
    spotlight?: string;
    forcedMuted?: string[];
    chatEnabled?: boolean;
  }) => {
    const current = parseRoomMetadata(room.metadata);
    const metadata = {
      ...current,
      ...next,
    };
    if (!metadata.spotlight) {
      delete metadata.spotlight;
    }
    if (!metadata.forcedMuted?.length) {
      delete metadata.forcedMuted;
    }
    if (metadata.chatEnabled === undefined) {
      delete metadata.chatEnabled;
    }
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

  useEffect(() => {
    const syncRoomMetadata = () => {
      const metadata = parseRoomMetadata(room.metadata);
      setSpotlightIdentity(metadata.spotlight);
      setForcedMutedIdentities(metadata.forcedMuted ?? []);
      setRoomChatEnabled(metadata.chatEnabled);
    };

    syncRoomMetadata();
    room.on(RoomEvent.Connected, syncRoomMetadata);
    room.on(RoomEvent.RoomMetadataChanged, syncRoomMetadata);
    return () => {
      room.off(RoomEvent.Connected, syncRoomMetadata);
      room.off(RoomEvent.RoomMetadataChanged, syncRoomMetadata);
    };
  }, [room]);

  useEffect(() => {
    if (!isForcedMuted || !localParticipant.isMicrophoneEnabled) return;
    void localParticipant.setMicrophoneEnabled(false);
  }, [isForcedMuted, localParticipant]);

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
    if (isForcedMuted) return;
    void localParticipant.setMicrophoneEnabled(!localParticipant.isMicrophoneEnabled);
  }, [isForcedMuted, localParticipant]);

  const toggleCam = useCallback(() => {
    void localParticipant.setCameraEnabled(!localParticipant.isCameraEnabled);
  }, [localParticipant]);

  const toggleScreenShare = useCallback(() => {
    if (!screenShareEnabled) return;
    void localParticipant.setScreenShareEnabled(!localParticipant.isScreenShareEnabled);
  }, [localParticipant, screenShareEnabled]);

  const toggleHandRaise = useCallback(() => {
    const currentMeta = parseParticipantMetadata(localParticipant.metadata);
    void localParticipant.setMetadata(JSON.stringify({
      ...currentMeta,
      handRaised: !(currentMeta.handRaised ?? false),
      signLanguageCode: signLanguageCode || null,
      captionLanguageCode: captionLanguageCode || null,
    }));
  }, [localParticipant, signLanguageCode, captionLanguageCode]);

  const openLanguageSettings = useCallback((requiresCaptionLanguage = false) => {
    setDraftSignLanguageCode(signLanguageCode);
    setDraftCaptionLanguageCode(captionLanguageCode);
    setCaptionsNeedLanguage(requiresCaptionLanguage);
    setLanguageSettingsError("");
    setIsSettingsOpen(true);
  }, [signLanguageCode, captionLanguageCode]);

  const applyLanguageSettings = useCallback(async () => {
    if (captionsNeedLanguage && !draftCaptionLanguageCode) {
      setLanguageSettingsError("Choose a caption language to enable captions.");
      return;
    }

    setIsSavingLanguages(true);
    setLanguageSettingsError("");

    try {
      let nextSignLanguageCode = draftSignLanguageCode;
      let nextCaptionLanguageCode = draftCaptionLanguageCode;

      if (rememberLanguageChoice) {
        const updatedUser = await userService.updateLanguagePreferences({
          signLanguageCode: draftSignLanguageCode || null,
          captionLanguageCode: draftCaptionLanguageCode || null,
        });
        nextSignLanguageCode = updatedUser.preferredSignLanguage?.code ?? "";
        nextCaptionLanguageCode = updatedUser.preferredCaptionLanguage?.code ?? "";
      }

      setSignLanguageCode(nextSignLanguageCode);
      setCaptionLanguageCode(nextCaptionLanguageCode);
      await updateLocalParticipantLanguageMetadata(nextSignLanguageCode, nextCaptionLanguageCode);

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
    rememberLanguageChoice,
    updateLocalParticipantLanguageMetadata,
  ]);

  const toggleCaptions = useCallback((open: boolean) => {
    if (open && !captionLanguageCode) {
      openLanguageSettings(true);
      return;
    }
    setIsCaptionsOpen(open);
  }, [openLanguageSettings, captionLanguageCode]);

  const handleSendReaction = useCallback((emoji: string) => {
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
  }, [displayName, sendReactionData]);

  const leaveMeeting = useCallback(() => {
    room.disconnect();
    navigate("/home");
  }, [navigate, room]);

  const endMeetingForAll = useCallback(async () => {
    try {
      await meetingService.endMeeting(meetingCode);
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
  }, []);

  const toggleParticipants = useCallback(() => {
    setIsParticipantsOpen((v) => !v);
    setIsChatOpen(false);
  }, []);

  const admitWaitingParticipant = useCallback(async (userId: number, admit: boolean) => {
    await meetingService.admitParticipant(meetingCode, userId, admit);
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

      <div className={styles["main-content"]}>
        <MeetingStage
          isDimmed={Boolean(isDimmed)}
          displayName={displayName}
          isCaptionsOpen={isCaptionsOpen}
          captionsPanelRef={captionsPanelRef}
          spotlightIdentity={spotlightIdentity}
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
      </div>

      <MeetingControlBar
        time={time}
        meetingCode={meetingCode}
        isMicOn={isMicrophoneEnabled}
        toggleMic={toggleMic}
        isMicLocked={isForcedMuted}
        isCamOn={isCameraEnabled}
        toggleCam={toggleCam}
        isScreenSharing={isScreenShareEnabled}
        toggleScreenShare={toggleScreenShare}
        canShareScreen={screenShareEnabled}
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
        onRememberChoiceChange={setRememberLanguageChoice}
      />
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
  const displayName = routeState.userName || "You";

  const [bootstrapState, setBootstrapState] = useState<MeetingBootstrapState>("initializing");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [livekitUrl, setLivekitUrl] = useState(routeState.livekitUrl ?? "");
  const [livekitToken, setLivekitToken] = useState(routeState.livekitToken ?? "");
  const [isHost, setIsHost] = useState(routeState.isHost ?? false);
  const [signLanguageCode, setSignLanguageCode] = useState(routeState.signLanguageCode ?? null);
  const [captionLanguageCode, setCaptionLanguageCode] = useState(routeState.captionLanguageCode ?? null);
  const [redirectCountdown, setRedirectCountdown] = useState(3);
  const hasConnectedRef = useRef(false);

  useEffect(() => {
    let active = true;

    const bootstrap = async () => {
      if (!meetingCode) {
        setErrorMsg("Meeting code is missing.");
        setBootstrapState("error");
        return;
      }

      if (routeState.livekitToken && routeState.livekitUrl) {
        setBootstrapState("ready");
        return;
      }

      try {
        const tokenData = await livekitService.getToken(meetingCode);
        if (!active) return;

        if (tokenData.status !== "JOINED" || !tokenData.token || !tokenData.url) {
          setErrorMsg(
            tokenData.status === "WAITING"
              ? "You are still waiting for the host to admit you."
              : "You cannot join this meeting.",
          );
          setBootstrapState("error");
          return;
        }

        setLivekitToken(tokenData.token);
        setLivekitUrl(tokenData.url);
        setIsHost(tokenData.isHost);
        setSignLanguageCode(tokenData.signLanguageCode ?? null);
        setCaptionLanguageCode(tokenData.captionLanguageCode ?? null);
        setBootstrapState("ready");
      } catch (error) {
        if (!active) return;
        console.error("Failed to initialize meeting room:", error);
        setErrorMsg((error as Error).message || "Failed to join meeting.");
        setBootstrapState("error");
      }
    };

    void bootstrap();
    return () => {
      active = false;
    };
  }, [meetingCode, routeState.livekitToken, routeState.livekitUrl]);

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
    if (hasConnectedRef.current) {
      setBootstrapState("ended");
    }
  }, []);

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
        videoCaptureDefaults: {
          resolution: VideoPresets.h720.resolution,
        },
      }}
      onConnected={() => {
        hasConnectedRef.current = true;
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
        routeDisplayName={displayName}
        tokenIsHost={isHost}
        initialSignLanguageCode={signLanguageCode}
        initialCaptionLanguageCode={captionLanguageCode}
        onEnded={() => setBootstrapState("ended")}
      />
    </LiveKitRoom>
  );
}
