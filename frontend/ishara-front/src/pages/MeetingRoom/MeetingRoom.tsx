import { useEffect, useRef, useState, useCallback } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import styles from "./MeetingRoom.module.css";

// Child Components
import MeetingStage from "./components/MeetingStage/MeetingStage";
import MeetingSidebar from "./components/MeetingSidebar/MeetingSidebar";
import MeetingControlBar from "./components/MeetingControlBar/MeetingControlBar";
import { useMeeting } from "../../hooks/useMeeting";

// Define Reaction Type
type FloatingReaction = {
  id: number;
  emoji: string;
  sender: string;
  left: number; // Random horizontal position (10% - 90%)
};

export default function MeetingRoom() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const location = useLocation();

  const meetingCode = code || '';

  const initialMicOn = location.state?.micOn ?? false;
  const initialCamOn = location.state?.camOn ?? false;

  // ─── useMeeting now handles EVERYTHING: LiveKit + STOMP + state ────────
  const {
    meetingState,
    errorMsg,
    meetingDetail,
    participants,
    chatMessages,
    currentUserId,
    // LiveKit participants (for track attachment in VideoTile)
    localParticipant,
    remoteParticipants,
    // Media controls (powered by LiveKit)
    isMicEnabled,
    isCamEnabled,
    isScreenShareEnabled,
    toggleMic,
    toggleCam,
    toggleScreenShare,
    // Hand raise (via LiveKit metadata)
    isHandRaised,
    toggleHandRaise,
    // Reactions
    sendReaction,
    receivedReaction,
    // Chat
    sendChatMessage,
    // Meeting lifecycle
    leaveMeeting,
    endMeeting: endMeetingApi,
  } = useMeeting({ meetingCode, initialMicOn, initialCamOn });

  const [chatInput, setChatInput] = useState("");
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isCaptionsOpen, setIsCaptionsOpen] = useState(false);
  const [displayName] = useState(location.state?.userName || "You");
  const [redirectCountdown, setRedirectCountdown] = useState(3);

  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isParticipantsOpen, setIsParticipantsOpen] = useState(false);
  const [isReactionsOpen, setIsReactionsOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // Floating Reactions State
  const [floatingReactions, setFloatingReactions] = useState<FloatingReaction[]>([]);

  const [isMobile, setIsMobile] = useState(
    typeof window !== "undefined" && window.innerWidth <= 900,
  );

  const isDimmed = isMobile && (isChatOpen || isParticipantsOpen);
  const [seconds, setSeconds] = useState(0);

  // Menu Refs
  const moreOptionsButtonRef = useRef<HTMLButtonElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const moreOptionsWrapperRef = useRef<HTMLDivElement | null>(null);
  const reactionsWrapperRef = useRef<HTMLDivElement | null>(null);

  // Scroll Refs
  const captionsPanelRef = useRef<HTMLDivElement | null>(null);
  const messagesListRef = useRef<HTMLDivElement | null>(null);
  const wasSmallScreenRef = useRef(isMobile);

  // Auto-navigate when meeting ends (for both host and participants)
  useEffect(() => {
    if (meetingState !== 'ended') return;
    setRedirectCountdown(3);
    const interval = setInterval(() => {
      setRedirectCountdown(prev => {
        if (prev <= 1) {
          clearInterval(interval);
          navigate('/home');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [meetingState, navigate]);

  useEffect(() => {
    // Basic timer logic
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const time = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

  const toggleMenu = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setIsMenuOpen((v) => !v);
  };

  const closeMenu = () => setIsMenuOpen(false);

  // Send Reaction Handler — shows locally AND broadcasts to all peers
  const handleSendReaction = (emoji: string) => {
    const newReaction: FloatingReaction = {
      id: Date.now(),
      emoji,
      sender: displayName,
      left: Math.floor(Math.random() * 80) + 10,
    };

    setFloatingReactions((prev) => [...prev, newReaction]);
    setIsReactionsOpen(false);

    // Broadcast to all other participants via LiveKit data channel
    sendReaction(emoji);

    setTimeout(() => {
      setFloatingReactions((prev) =>
        prev.filter((r) => r.id !== newReaction.id),
      );
    }, 3000);
  };

  // Incoming reaction from a remote participant
  useEffect(() => {
    if (!receivedReaction) return;
    const incoming: FloatingReaction = {
      id: Date.now() + Math.random(), // keep unique even if same ms
      emoji: receivedReaction.emoji,
      sender: receivedReaction.senderName,
      left: Math.floor(Math.random() * 80) + 10,
    };
    setFloatingReactions((prev) => [...prev, incoming]);
    const timer = setTimeout(() => {
      setFloatingReactions((prev) => prev.filter((r) => r.id !== incoming.id));
    }, 3000);
    return () => clearTimeout(timer);
  }, [receivedReaction]);

  // Click Outside Listener (Merged for both menus)
  useEffect(() => {
    if (!isMenuOpen && !isReactionsOpen) return;

    const onClick = (e: MouseEvent) => {
      const target = e.target as Node;

      if (
        isMenuOpen &&
        moreOptionsWrapperRef.current &&
        !moreOptionsWrapperRef.current.contains(target)
      ) {
        closeMenu();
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


  const handleEndMeeting = () => {
    endMeetingApi();
  }
  
  const handleLeaveMeeting = () => {
    leaveMeeting();
    navigate("/home");
  }

  function sendMessage() {
    const text = chatInput.trim();
    if (!text) return;
    sendChatMessage(text);
    setChatInput("");
  }

  useEffect(() => {
    const el = messagesListRef.current;
    if (!isChatOpen || !el) return;
    el.scrollTop = el.scrollHeight;
  }, [chatMessages, isChatOpen]);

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
    if (isCaptionsOpen && captionsPanelRef.current) {
      setTimeout(() => {
        if (captionsPanelRef.current) {
          captionsPanelRef.current.scrollTop = captionsPanelRef.current.scrollHeight;
        }
      }, 100);
    }
  }, [isCaptionsOpen]);


  // Routing conditions (Loading / Error states)
  if (meetingState === 'initializing' || meetingState === 'connecting') {
     return <div style={{ display: 'flex', height: '100vh', justifyContent: 'center', alignItems: 'center', color: '#fff', fontSize: '20px' }}>
         Connecting to meeting...
     </div>;
  }

  if (meetingState === 'error') {
      return <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', justifyContent: 'center', alignItems: 'center', color: '#ff4d4d', fontSize: '20px' }}>
         <h2>Error Join Meeting</h2>
         <p>{errorMsg}</p>
         <button onClick={() => navigate('/home')} style={{ marginTop: '20px', padding: '10px 20px', borderRadius: '8px', cursor: 'pointer' }}>Back to Dashboard</button>
      </div>
  }

  if (meetingState === 'ended') {
    return (
      <div style={{
        display: 'flex', flexDirection: 'column', height: '100vh',
        justifyContent: 'center', alignItems: 'center',
        background: 'linear-gradient(135deg, #0f0f1a 0%, #1a1a2e 100%)',
        color: '#fff', gap: '16px', textAlign: 'center', padding: '24px'
      }}>
        <div style={{ fontSize: '48px' }}>👋</div>
        <h2 style={{ fontSize: '24px', fontWeight: 600, margin: 0 }}>Meeting Ended</h2>
        <p style={{ color: '#888', margin: 0 }}>The meeting has been ended by the host.</p>
        <p style={{ color: '#666', fontSize: '14px' }}>
          Redirecting to dashboard in <strong style={{ color: '#a78bfa' }}>{redirectCountdown}</strong>s...
        </p>
        <button
          onClick={() => navigate('/home')}
          style={{
            marginTop: '8px', padding: '10px 28px', borderRadius: '8px',
            cursor: 'pointer', background: '#7c5cfc', color: 'white',
            border: 'none', fontSize: '15px', fontWeight: 500
          }}
        >
          Back to Dashboard
        </button>
      </div>
    );
  }

  const isHost = meetingDetail?.host.id === currentUserId;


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
          currentUserId={currentUserId}
          participants={participants}
          localParticipant={localParticipant}
          remoteParticipants={remoteParticipants}
          isDimmed={Boolean(isDimmed)}
          isCamOn={isCamEnabled}
          displayName={displayName}
          isMicOn={isMicEnabled}
          isHandRaised={isHandRaised}
          isScreenSharing={isScreenShareEnabled}
          isCaptionsOpen={isCaptionsOpen}
          captionsPanelRef={captionsPanelRef}
        />

        <MeetingSidebar
          isParticipantsOpen={isParticipantsOpen}
          closeParticipants={closeParticipants}
          isChatOpen={isChatOpen}
          closeChat={closeChat}
          currentUserId={currentUserId}
          participants={participants}
          localParticipant={localParticipant}
          remoteParticipants={remoteParticipants}
          messages={chatMessages}
          chatInput={chatInput}
          setChatInput={setChatInput}
          sendMessage={sendMessage}
          messagesListRef={messagesListRef}
        />
      </div>

      <MeetingControlBar
        time={time}
        meetingCode={meetingCode}
        isMicOn={isMicEnabled}
        toggleMic={toggleMic}
        isCamOn={isCamEnabled}
        toggleCam={toggleCam}
        isScreenSharing={isScreenShareEnabled}
        toggleScreenShare={toggleScreenShare}
        isHandRaised={isHandRaised}
        setIsHandRaised={toggleHandRaise}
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
        endMeeting={handleEndMeeting}
        leaveMeeting={handleLeaveMeeting}
        isHost={isHost}
        moreOptionsWrapperRef={moreOptionsWrapperRef}
        moreOptionsButtonRef={moreOptionsButtonRef}
        moreMenuRef={moreMenuRef}
        reactionsWrapperRef={reactionsWrapperRef}
        onSendReaction={handleSendReaction}
      />
    </div>
  );
}
