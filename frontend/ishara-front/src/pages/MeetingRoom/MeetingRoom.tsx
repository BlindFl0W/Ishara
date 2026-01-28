import { useEffect, useRef, useState, useCallback } from "react";
import { useLocation } from "react-router-dom";
import styles from "./MeetingRoom.module.css"; // Now scoped as object

// Child Components
import MeetingStage from "./components/MeetingStage/MeetingStage";
import MeetingSidebar, {
  type Message,
} from "./components/MeetingSidebar/MeetingSidebar";
import MeetingControlBar from "./components/MeetingControlBar/MeetingControlBar";
import {useAuthCheck} from "../../components/useAuthCheck.tsx";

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
  const [displayName] = useState(userName || "You"); // Store the name

  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isParticipantsOpen, setIsParticipantsOpen] = useState(false);

  const [isShareOpen, setIsShareOpen] = useState(false);
  const [isReactionsOpen, setIsReactionsOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const [isMobile, setIsMobile] = useState(
    typeof window !== "undefined" && window.innerWidth <= 900,
  );

  // Derived state for UI dimming
  const isDimmed = isMobile && (isChatOpen || isParticipantsOpen);

  const [seconds, setSeconds] = useState(0);

  /* ===============================
      --- REFS (DOM MIRRORING) ---
   =============================== */

  // Menu Refs
  const moreOptionsButtonRef = useRef<HTMLButtonElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const moreOptionsWrapperRef = useRef<HTMLDivElement | null>(null);

  // Media Refs
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const camPlaceholderRef = useRef<HTMLDivElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);

  // Scroll Refs
  const captionsPanelRef = useRef<HTMLDivElement | null>(null);
  const messagesListRef = useRef<HTMLDivElement | null>(null);

  const wasSmallScreenRef = useRef(isMobile);

  /* ===============================
      --- TIMER (initTimer) ---
   =============================== */

  useEffect(() => {
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const time = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

  /* ===============================
      --- MENU LOGIC (toggleMenu) ---
   =============================== */

  const toggleMenu = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setIsMenuOpen((v) => !v);
  };

  const closeMenu = () => setIsMenuOpen(false);

  // Click Outside Listener for Menu
  useEffect(() => {
    if (!isMenuOpen) return;

    const onClick = (e: MouseEvent) => {
      if (
        moreOptionsWrapperRef.current &&
        !moreOptionsWrapperRef.current.contains(e.target as Node)
      ) {
        closeMenu();
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMenu();
    };

    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [isMenuOpen]);

  /* ===============================
      --- MEDIA INIT ---
   =============================== */

  useEffect(() => {
    let mounted = true;

    async function initMeetingMedia() {
      if (!localVideoRef.current || !camPlaceholderRef.current) return;

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });

        if (!mounted) return;

        stream
          .getAudioTracks()
          .forEach((t) => (t.enabled = micOn !== undefined ? micOn : true));
        stream
          .getVideoTracks()
          .forEach((t) => (t.enabled = camOn !== undefined ? camOn : true));

        localStreamRef.current = stream;
        localVideoRef.current.srcObject = stream;
      } catch (error) {
        console.error("Media Error:", error);
      }
    }

    initMeetingMedia();

    return () => {
      mounted = false;
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, [micOn, camOn]);

  function toggleMic() {
    setIsMicOn((prev: boolean) => {
      const next = !prev;
      localStreamRef.current
        ?.getAudioTracks()
        .forEach((t) => (t.enabled = next));
      return next;
    });
  }

  function toggleCam() {
    setIsCamOn((prev: boolean) => {
      const next = !prev;
      localStreamRef.current
        ?.getVideoTracks()
        .forEach((t) => (t.enabled = next));
      return next;
    });
  }

  /* ===============================
      --- CHAT LOGIC ---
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

  // Auto-scroll chat
  useEffect(() => {
    const el = messagesListRef.current;
    if (!isChatOpen || !el) return;

    el.scrollTop = el.scrollHeight;
  }, [messages, isChatOpen]);

  /* ===============================
      --- LAYOUT & RESIZE LOGIC ---
   =============================== */
  function toggleChat() {
    setIsChatOpen((v) => !v);
    setIsParticipantsOpen(false);
  }

  function toggleParticipants() {
    setIsParticipantsOpen((v) => !v);
    setIsChatOpen(false);
  }

  const closeParticipants = useCallback(() => {
    // sidebar.classList.remove("open");
    setIsParticipantsOpen(false);
  }, []);

  const closeChat = useCallback(() => {
    // sidebar.classList.remove("open");
    setIsChatOpen(false);
  }, []);

  // Handle Resize Events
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

  // Handle Tooltips
  useEffect(() => {
    let tooltipTimeout: number | undefined;
    const tooltipElements =
      document.querySelectorAll<HTMLElement>("[data-tooltip]");
    const cleanups: (() => void)[] = [];

    tooltipElements.forEach((el) => {
      const onEnter = () => {
        clearTimeout(tooltipTimeout);
        if (!document.body.classList.contains("tooltips-warm")) {
          tooltipTimeout = window.setTimeout(() => {
            document.body.classList.add("tooltips-warm");
          }, 500);
        }
      };

      const onLeave = () => {
        clearTimeout(tooltipTimeout);
        tooltipTimeout = window.setTimeout(() => {
          document.body.classList.remove("tooltips-warm");
        }, 500);
      };

      const onDown = () => {
        document.body.classList.remove("tooltips-warm");
      };

      el.addEventListener("mouseenter", onEnter);
      el.addEventListener("mouseleave", onLeave);
      el.addEventListener("mousedown", onDown);

      cleanups.push(() => {
        el.removeEventListener("mouseenter", onEnter);
        el.removeEventListener("mouseleave", onLeave);
        el.removeEventListener("mousedown", onDown);
      });
    });

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, []);

  // Auto-scroll Captions
  useEffect(() => {
    if (isCaptionsOpen && captionsPanelRef.current) {
      // Small timeout ensures the CSS transition has started/finished layout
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
      <div className={styles["main-content"]}>
        {/* 1. Video Stage & Captions */}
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

        {/* 2. Sidebar (Chat & Participants) */}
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
      />
    </div>
  );
}
