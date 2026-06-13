import React from "react";
import { type LocalParticipant, type RemoteParticipant } from "livekit-client";
import styles from "./MeetingSidebar.module.css";
import { Close_ICON, Send_MSG_SVG } from "../MeetingIcons";
import { parseParticipantMetadata } from "../../../../utils/livekitMetadata";
import type { ChatMessageResponse, MeetingParticipantResponse } from "../../../../types/meeting.types";

interface MeetingSidebarProps {
  isParticipantsOpen: boolean;
  closeParticipants: () => void;
  isChatOpen: boolean;
  closeChat: () => void;
  currentUserId: number | null;
  participants: MeetingParticipantResponse[];
  localParticipant: LocalParticipant | null;
  remoteParticipants: RemoteParticipant[];
  isHost: boolean;
  spotlightIdentity?: string;
  forcedMutedIdentities: string[];
  onAdmitParticipant: (userId: number, admit: boolean) => Promise<void>;
  onKickParticipant: (userId: number) => Promise<void>;
  onMuteParticipantMic: (userId: number, muted: boolean) => Promise<void>;
  onSpotlightParticipant: (identity: string) => Promise<void>;
  onClearSpotlight: () => Promise<void>;
  messages: ChatMessageResponse[];
  chatInput: string;
  setChatInput: (val: string) => void;
  sendMessage: () => void;
  messagesListRef: React.RefObject<HTMLDivElement | null>;
  chatEnabled: boolean;
  onToggleChatEnabled: (enabled: boolean) => void;
}

export default function MeetingSidebar({
  isParticipantsOpen,
  closeParticipants,
  isChatOpen,
  closeChat,
  currentUserId,
  participants,
  localParticipant,
  remoteParticipants,
  isHost,
  spotlightIdentity,
  forcedMutedIdentities,
  onAdmitParticipant,
  onKickParticipant,
  onMuteParticipantMic,
  onSpotlightParticipant,
  onClearSpotlight,
  messages,
  chatInput,
  setChatInput,
  sendMessage,
  messagesListRef,
  chatEnabled,
  onToggleChatEnabled,
}: MeetingSidebarProps) {
  const [openActionMenuSid, setOpenActionMenuSid] = React.useState<string | null>(null);
  const [pendingAction, setPendingAction] = React.useState<string | null>(null);
  const [userToKick, setUserToKick] = React.useState<{ id: number; name: string } | null>(null);

  React.useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (openActionMenuSid && !target.closest(`.${styles["participant-menu-wrapper"]}`)) {
        setOpenActionMenuSid(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [openActionMenuSid]);

  const liveParticipants = [
    ...(localParticipant ? [localParticipant] : []),
    ...remoteParticipants,
  ];

  const participantRows = liveParticipants.map((lkp) => {
    const dbParticipant = participants.find((p) =>
      p.livekitIdentity === lkp.identity || p.user.id === Number(lkp.identity)
    );
    return { lkp, dbParticipant };
  });

  const waitingParticipants = participants.filter((p) => p.waitingRoomStatus === "PENDING");

  const runParticipantAction = async (key: string, action: () => Promise<void>) => {
    setPendingAction(key);
    try {
      await action();
    } finally {
      setPendingAction(null);
      setOpenActionMenuSid(null);
    }
  };

  return (
    <>
      <aside className={`${styles.sidebar} ${isParticipantsOpen && styles.open}`}>
        <div className={styles["sidebar-header"]}>
          <h2>Participants ({participantRows.length})</h2>
          <button className={styles["btn-close-sidebar"]} onClick={closeParticipants}>
            {Close_ICON}
          </button>
        </div>

        <div className={styles["participants-list"]}>
          {isHost && waitingParticipants.length > 0 && (
            <div className={styles["waiting-section"]}>
              <div className={styles["section-header"]}>
                <div className={styles["section-title"]}>Waiting Room</div>
                {waitingParticipants.length > 1 && (
                  <div className={styles["bulk-actions"]}>
                    <button
                      type="button"
                      className={styles["btn-deny-all"]}
                      onClick={() => void Promise.allSettled(waitingParticipants.map(p => onAdmitParticipant(p.user.id, false)))}
                    >
                      Deny All
                    </button>
                    <button
                      type="button"
                      className={styles["btn-admit-all"]}
                      onClick={() => void Promise.allSettled(waitingParticipants.map(p => onAdmitParticipant(p.user.id, true)))}
                    >
                      Admit All
                    </button>
                  </div>
                )}
              </div>
              {waitingParticipants.map((p) => {
                const wName = p.user.name;
                const wAvatar = p.user.avatarUrl;
                return (
                <div key={p.participantId} className={styles["participant-container"]}>
                  <div className={styles["participant-item"]}>
                    <div className={styles.avatar}>
                      {wAvatar ? (
                        <img src={wAvatar} alt={wName} className={styles["avatar-img"]} />
                      ) : (
                        wName.charAt(0).toUpperCase()
                      )}
                    </div>
                    <div className={styles["p-info"]}>
                      <span className={styles["p-name"]}>{wName}</span>
                      <span className={styles["p-status"]}>Waiting for admission</span>
                    </div>
                  </div>
                  <div className={styles["p-actions"]}>
                    <button
                      disabled={pendingAction === `admit-${p.user.id}`}
                      onClick={() => void runParticipantAction(
                        `admit-${p.user.id}`,
                        () => onAdmitParticipant(p.user.id, true),
                      )}
                    >
                      Admit
                    </button>
                    <button
                      disabled={pendingAction === `deny-${p.user.id}`}
                      onClick={() => void runParticipantAction(
                        `deny-${p.user.id}`,
                        () => onAdmitParticipant(p.user.id, false),
                      )}
                    >
                      Deny
                    </button>
                  </div>
                </div>
              )})}
            </div>
          )}

          {participantRows.map(({ lkp, dbParticipant }) => {
            const userId = dbParticipant?.user.id ?? Number(lkp.identity);
            const username = lkp.name || dbParticipant?.user.name || "Participant";
            const avatarUrl = dbParticipant?.user.avatarUrl;
            const isMe = currentUserId === userId || lkp.isLocal;
            const audioOn = lkp.isMicrophoneEnabled;
            const videoOn = lkp.isCameraEnabled;
            const handRaised = parseParticipantMetadata(lkp.metadata).handRaised ?? false;
            const isSpotlighted = spotlightIdentity === lkp.identity;
            const menuOpen = openActionMenuSid === lkp.sid;
            const isForcedMuted = forcedMutedIdentities.includes(lkp.identity);

            return (
              <div key={lkp.sid} className={styles["participant-container"]}>
                <div className={styles["participant-item"]}>
                  <div className={`${styles.avatar} ${isMe ? styles["local-avatar"] : ""}`}>
                    {avatarUrl ? (
                      <img src={avatarUrl} alt={username} className={styles["avatar-img"]} />
                    ) : (
                      username.charAt(0).toUpperCase()
                    )}
                  </div>
                  <div className={styles["p-info"]}>
                    <span className={styles["p-name"]}>
                      {username} {isMe ? "(YOU)" : ""}
                    </span>
                    {dbParticipant?.role === "HOST" && <span className={styles["p-status"]}>Meeting Host</span>}
                    {isSpotlighted && <span className={styles["p-status"]}>Spotlighted</span>}
                    {isForcedMuted && <span className={styles["p-status"]}>Muted by host</span>}
                  </div>
                </div>
                <div className={styles["p-icons"]}>
                  {handRaised && <i className="fa-solid fa-hand fa-fw" style={{ marginRight: "8px", color: "#3b82f6" }}></i>}
                  <i className={`fa-solid fa-fw ${audioOn ? "fa-microphone" : "fa-microphone-slash"} ${!audioOn ? styles["text-red"] : ""}`}></i>
                  <i className={`fa-solid fa-fw ${videoOn ? "fa-video" : "fa-video-slash"} ${!videoOn ? styles["text-red"] : ""}`}></i>
                </div>

                {isHost && Number.isFinite(userId) && (
                  <div className={styles["participant-menu-wrapper"]}>
                    <button
                      className={styles["participant-menu-trigger"]}
                      aria-label={`Manage ${username}`}
                      aria-expanded={menuOpen}
                      onClick={() => setOpenActionMenuSid(menuOpen ? null : lkp.sid)}
                    >
                      <i className="fa-solid fa-ellipsis-vertical"></i>
                    </button>

                    {menuOpen && (
                      <div className={styles["participant-action-menu"]}>
                        {!isMe && (
                          <button
                            disabled={pendingAction === `mute-${userId}`}
                            onClick={() => void runParticipantAction(
                              `mute-${userId}`,
                              () => onMuteParticipantMic(userId, !isForcedMuted),
                            )}
                          >
                            {isForcedMuted ? "Enable mic" : "Disable mic"}
                          </button>
                        )}
                        <button
                          disabled={pendingAction === `spotlight-${lkp.identity}`}
                          onClick={() => void runParticipantAction(
                            `spotlight-${lkp.identity}`,
                            () => (
                              isSpotlighted
                                ? onClearSpotlight()
                                : onSpotlightParticipant(lkp.identity)
                            ),
                          )}
                        >
                          {isSpotlighted ? "Remove spotlight" : "Spotlight"}
                        </button>
                        {!isMe && (
                          <button
                            className={styles.danger}
                            disabled={pendingAction === `kick-${userId}`}
                            onClick={() => setUserToKick({ id: userId, name: username })}
                          >
                            Kick
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </aside>

      <aside className={`${styles.sidebar} ${isChatOpen && styles.open}`}>
        <div className={styles["sidebar-header"]}>
          <h2>In-call Messages</h2>
          <button className={styles["btn-close-sidebar"]} onClick={closeChat}>
            {Close_ICON}
          </button>
        </div>

        {isHost && (
          <div className={styles["host-chat-controls"]}>
            <span>Allow participants to chat</span>
            <label className={styles["toggle-switch"]}>
              <input
                type="checkbox"
                checked={chatEnabled}
                onChange={(e) => onToggleChatEnabled(e.target.checked)}
              />
              <span className={styles.slider}></span>
            </label>
          </div>
        )}

        <div className={styles["messages-list"]} ref={messagesListRef}>
          {messages.map((msg) => {
            const isMe = currentUserId === msg.senderId;
            const timeStr = new Date(msg.sentAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
            return (
              <div key={msg.id} className={styles["message-group"]}>
                <div className={styles["msg-meta"]}>
                  <span>{isMe ? "You" : msg.senderName}</span>
                  <span className={styles.time}>{timeStr}</span>
                </div>
                <div className={`${styles["msg-bubble"]} ${isMe ? styles.outgoing : styles.incoming}`}>
                  {msg.message}
                </div>
              </div>
            );
          })}
        </div>

        <div className={styles["input-area"]}>
          <div className={styles["input-wrapper"]}>
            <input
              type="text"
              placeholder={!chatEnabled && !isHost ? "Chat is disabled for participants" : "Type message here..."}
              value={chatInput}
              disabled={!chatEnabled && !isHost}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && chatInput.trim()) {
                  sendMessage();
                }
              }}
            />

            <button
              className={styles["btn-send"]}
              onClick={sendMessage}
              disabled={(!chatEnabled && !isHost) || !chatInput.trim()}
            >
              {Send_MSG_SVG}
            </button>
          </div>
        </div>
      </aside>

      {userToKick && (
        <div className={styles["modal-overlay"]} onClick={() => setUserToKick(null)}>
          <div className={styles["confirm-modal"]} onClick={(e) => e.stopPropagation()}>
            <h3>Remove Participant</h3>
            <p>
              Are you sure you want to remove <strong>{userToKick.name}</strong> from this meeting?
            </p>
            <div className={styles["modal-actions"]}>
              <button
                className={styles["modal-cancel"]}
                onClick={() => setUserToKick(null)}
              >
                Cancel
              </button>
              <button
                className={styles["modal-delete"]}
                onClick={() => {
                  void runParticipantAction(
                    `kick-${userToKick.id}`,
                    () => onKickParticipant(userToKick.id)
                  );
                  setUserToKick(null);
                }}
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
