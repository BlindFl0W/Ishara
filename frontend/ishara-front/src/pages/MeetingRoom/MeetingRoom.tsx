import { useEffect, useRef, useState, useCallback } from "react";
import { useLocation } from "react-router-dom";
import styles from "./MeetingRoom.module.css";

// Child Components
import MeetingStage from "./components/MeetingStage/MeetingStage";
import MeetingSidebar, {
  type Message,
} from "./components/MeetingSidebar/MeetingSidebar";
import MeetingControlBar from "./components/MeetingControlBar/MeetingControlBar";
import {useAuthCheck} from "../../components/useAuthCheck.tsx";

// Define Reaction Type
type FloatingReaction = {
  id: number;
  emoji: string;
  sender: string;
  left: number; // Random horizontal position (10% - 90%)
};

export default function MeetingRoom() {
  useAuthCheck();

  /* ===============================
      --- ROUTER STATE ---
   =============================== */
  const location = useLocation();
  const { userName, micOn, camOn } = location.state || {};

  /* ===============================
      --- STATE ---
   =============================== */

  const [messages, setMessages] = useState<Message[]>([]);
  const [chatInput, setChatInput] = useState("");

  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const [isHandRaised, setIsHandRaised] = useState(false);
  const [isCaptionsOpen, setIsCaptionsOpen] = useState(false);

  const [isMicOn, setIsMicOn] = useState(micOn !== undefined ? micOn : true);
  const [isCamOn, setIsCamOn] = useState(camOn !== undefined ? camOn : true);
  const [displayName] = useState(userName || "You");

  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isParticipantsOpen, setIsParticipantsOpen] = useState(false);

  const [isShareOpen, setIsShareOpen] = useState(false);
  const [isReactionsOpen, setIsReactionsOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // NEW: Floating Reactions State
  const [floatingReactions, setFloatingReactions] = useState<
    FloatingReaction[]
  >([]);

  const [isMobile, setIsMobile] = useState(
    typeof window !== "undefined" && window.innerWidth <= 900,
  );

  const isDimmed = isMobile && (isChatOpen || isParticipantsOpen);
  const [seconds, setSeconds] = useState(0);

  /* ===============================
      --- REFS ---
   =============================== */

  // Menu Refs
  const moreOptionsButtonRef = useRef<HTMLButtonElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const moreOptionsWrapperRef = useRef<HTMLDivElement | null>(null);

  // NEW: Reactions Menu Ref
  const reactionsWrapperRef = useRef<HTMLDivElement | null>(null);

  // Media Refs
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const camPlaceholderRef = useRef<HTMLDivElement | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  // Scroll Refs
  const captionsPanelRef = useRef<HTMLDivElement | null>(null);
  const messagesListRef = useRef<HTMLDivElement | null>(null);

  const wasSmallScreenRef = useRef(isMobile);



  /* ===============================
      --- MEDIA HELPERS ---
   =============================== */
  // Updates the stream by stopping removed tracks and adding new ones
  const updateStream = (newTrack: MediaStreamTrack | null, type: 'video' | 'audio') => {
    setLocalStream((prevStream) => {
      const currentStream = prevStream || new MediaStream();
      const tracksToKeep = currentStream.getTracks().filter((t) => t.kind !== type);
      const tracksToStop = currentStream.getTracks().filter((t) => t.kind === type);

      tracksToStop.forEach((t) => t.stop()); // Stop hardware

      const newStream = new MediaStream(tracksToKeep);
      if (newTrack) newStream.addTrack(newTrack);
      return newStream;
    });
  };
  /* ===============================
      --- TIMER ---
   =============================== */

  useEffect(() => {
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const time = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

  /* ===============================
      --- MENU & REACTIONS LOGIC ---
   =============================== */

  const toggleMenu = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setIsMenuOpen((v) => !v);
  };

  const closeMenu = () => setIsMenuOpen(false);

  // NEW: Send Reaction Handler
  const handleSendReaction = (emoji: string) => {
    const newReaction: FloatingReaction = {
      id: Date.now(),
      emoji,
      sender: displayName,
      left: Math.floor(Math.random() * 80) + 10, // Random pos 10% to 90%
    };

    setFloatingReactions((prev) => [...prev, newReaction]);
    setIsReactionsOpen(false); // Close menu

    // Remove reaction after 3 seconds (animation duration)
    setTimeout(() => {
      setFloatingReactions((prev) =>
        prev.filter((r) => r.id !== newReaction.id),
      );
    }, 3000);
  };

  // Click Outside Listener (Merged for both menus)
  useEffect(() => {
    if (!isMenuOpen && !isReactionsOpen) return;

    const onClick = (e: MouseEvent) => {
      const target = e.target as Node;

      // Close More Options
      if (
        isMenuOpen &&
        moreOptionsWrapperRef.current &&
        !moreOptionsWrapperRef.current.contains(target)
      ) {
        closeMenu();
      }

      // Close Reactions Menu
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
        closeMenu();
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

/* ===============================
      --- MEDIA INIT & HANDLE ---
   =============================== */

  // 1. Initial Setup: Request only what was enabled in the lobby
  useEffect(() => {
    async function initMedia() {
      // If both are off, do nothing
      if (!isMicOn && !isCamOn) return;

      try {
        const constraints = {
          audio: isMicOn,
          video: isCamOn,
        };
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        setLocalStream(stream);
      } catch (error) {
        console.error("Initial Media Error:", error);
      }
    }
    initMedia();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Run once on mount

  // 2. Sync Stream to Video Element
  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
      localVideoRef.current.play().catch((e) => console.error("Play error:", e));
    }
  }, [localStream, isCamOn]);

  const toggleMic = async () => {
    if (isMicOn) {
      // Turn OFF: Stop hardware
      updateStream(null, 'audio');
      setIsMicOn(false);
    } else {
      // Turn ON: Request hardware
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        updateStream(stream.getAudioTracks()[0], 'audio');
        setIsMicOn(true);
      } catch (err) {
        console.error("Mic permission denied:", err);
      }
    }
  };

  const toggleCam = async () => {
    if (isCamOn) {
      // Turn OFF: Stop hardware
      updateStream(null, 'video');
      setIsCamOn(false);
    } else {
      // Turn ON: Request hardware
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        updateStream(stream.getVideoTracks()[0], 'video');
        setIsCamOn(true);
      } catch (err) {
        console.error("Camera permission denied:", err);
      }
    }
  };
  /* ===============================
      --- CHAT LOGIC (No Changes) ---
   =============================== */
  function sendMessage() {
    const text = chatInput.trim();
    if (!text) return;
    setMessages((prev) => [
      ...prev,
      {
        id: Date.now(),
        author: "You",
        text,
        time: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      },
    ]);
    setChatInput("");
  }

  useEffect(() => {
    const el = messagesListRef.current;
    if (!isChatOpen || !el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, isChatOpen]);

  /* ===============================
      --- LAYOUT & RESIZE (No Changes) ---
   =============================== */
  function toggleChat() {
    setIsChatOpen((v) => !v);
    setIsParticipantsOpen(false);
  }

  function toggleParticipants() {
    setIsParticipantsOpen((v) => !v);
    setIsChatOpen(false);
  }

  const closeParticipants = useCallback(() => setIsParticipantsOpen(false), []);
  const closeChat = useCallback(() => setIsChatOpen(false), []);

  useEffect(() => {
    let resizeTimer: number | undefined;
    const onResize = () => {
      const nextIsMobile = window.innerWidth <= 900;
      const wasSmallScreen = wasSmallScreenRef.current;
      setIsMobile(nextIsMobile);
      const chatOpen = isChatOpen;
      const partOpen = isParticipantsOpen;

      if (nextIsMobile && chatOpen && partOpen) {
        closeParticipants();
      }
      document.body.classList.add("resize-animation-stopper");
      clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        document.body.classList.remove("resize-animation-stopper");
      }, 400);

      if (nextIsMobile && !wasSmallScreen && (chatOpen || partOpen)) {
        closeParticipants();
        closeChat();
      }
      wasSmallScreenRef.current = nextIsMobile;
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [isChatOpen, isParticipantsOpen, closeChat, closeParticipants]);

  useEffect(() => {
    // Tooltip logic (omitted for brevity, same as before)
    return () => {};
  }, []);

  useEffect(() => {
    if (isCaptionsOpen && captionsPanelRef.current) {
      setTimeout(() => {
        if (captionsPanelRef.current) {
          captionsPanelRef.current.scrollTop =
            captionsPanelRef.current.scrollHeight;
        }
      }, 100);
    }
  }, [isCaptionsOpen]);

  /* ===============================
      --- RENDER ---
   =============================== */
  return (
    <div className={styles["app-container"]}>
      {/* NEW: Floating Reactions Layer */}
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
          isCamOn={isCamOn}
          localVideoRef={localVideoRef}
          camPlaceholderRef={camPlaceholderRef}
          displayName={displayName}
          isMicOn={isMicOn}
          isHandRaised={isHandRaised}
          isCaptionsOpen={isCaptionsOpen}
          captionsPanelRef={captionsPanelRef}
        />

        <MeetingSidebar
          isParticipantsOpen={isParticipantsOpen}
          closeParticipants={closeParticipants}
          isChatOpen={isChatOpen}
          closeChat={closeChat}
          displayName={displayName}
          isMicOn={isMicOn}
          isCamOn={isCamOn}
          messages={messages}
          chatInput={chatInput}
          setChatInput={setChatInput}
          sendMessage={sendMessage}
          messagesListRef={messagesListRef}
        />
      </div>

      {/* Control Bar: Now accepts reaction handlers */}
      <MeetingControlBar
        time={time}
        isMicOn={isMicOn}
        toggleMic={toggleMic}
        isCamOn={isCamOn}
        toggleCam={toggleCam}
        isShareOpen={isShareOpen}
        setIsShareOpen={setIsShareOpen}
        isHandRaised={isHandRaised}
        setIsHandRaised={setIsHandRaised}
        isReactionsOpen={isReactionsOpen}
        setIsReactionsOpen={setIsReactionsOpen}
        isCaptionsOpen={isCaptionsOpen}
        setIsCaptionsOpen={setIsCaptionsOpen}
        isSettingsOpen={isSettingsOpen}
        setIsSettingsOpen={setIsSettingsOpen}
        isMenuOpen={isMenuOpen}
        toggleMenu={toggleMenu}
        closeMenu={closeMenu}
        isParticipantsOpen={isParticipantsOpen}
        toggleParticipants={toggleParticipants}
        isChatOpen={isChatOpen}
        toggleChat={toggleChat}
        moreOptionsWrapperRef={moreOptionsWrapperRef}
        moreOptionsButtonRef={moreOptionsButtonRef}
        moreMenuRef={moreMenuRef}
        // NEW Props
        reactionsWrapperRef={reactionsWrapperRef}
        onSendReaction={handleSendReaction}
      />
    </div>
  );
}
