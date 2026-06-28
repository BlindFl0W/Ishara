import { useState, useRef, useEffect } from "react";
import styles from "./MeetingTopBar.module.css";
import { Participants_SVG } from "../MeetingIcons";
import type { MeetingParticipantResponse, RaisedHand } from "../../../../types/meeting.types";

interface MeetingTopBarProps {
  time: string;
  meetingCode: string;
  title: string;
  participantCount: number;
  onParticipantsClick: () => void;
  isHost: boolean;
  waitingParticipants: MeetingParticipantResponse[];
  onAdmitParticipant: (userId: number, admit: boolean) => Promise<void>;
  onResolveAll: (admit: boolean) => Promise<void>;
  raisedHands: RaisedHand[];
  /** True while the host has summarization enabled — shows a capture indicator to everyone. */
  summaryActive?: boolean;
}

export default function MeetingTopBar({
  time,
  meetingCode,
  title,
  participantCount,
  onParticipantsClick,
  isHost,
  waitingParticipants,
  onAdmitParticipant,
  onResolveAll,
  raisedHands,
  summaryActive,
}: MeetingTopBarProps) {
  const [copied, setCopied] = useState(false);
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (waitingParticipants.length === 0) {
      setIsDropdownOpen(false);
    }
  }, [waitingParticipants.length]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (dropdownRef.current && !dropdownRef.current.contains(target)) {
        setIsDropdownOpen(false);
      }
    };
    if (isDropdownOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isDropdownOpen]);

  const handleActionAll = async (admit: boolean) => {
    await onResolveAll(admit);
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(meetingCode).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const handleAction = async (userId: number, admit: boolean) => {
    setPendingId(userId);
    try {
      await onAdmitParticipant(userId, admit);
    } finally {
      setPendingId(null);
    }
  };

  const showWaiting = isHost && waitingParticipants.length > 0;
  const visibleWaiting = waitingParticipants.slice(0, 2);
  const hasMoreWaiting = waitingParticipants.length > 2;

  return (
    <div className={styles["top-bar"]}>
      <div className={styles["top-bar-left"]}>
        <span className={styles.time}>{time}</span>
        <span className={styles.divider}>|</span>
        <div className={styles["code-container"]}>
          <span className={styles.code}>{meetingCode}</span>
          <button
            className={styles["btn-copy"]}
            onClick={handleCopyCode}
            data-tooltip={copied ? "Copied!" : "Copy Code"}
            aria-label="Copy meeting code"
          >
            <i className={`fa-regular ${copied ? "fa-circle-check" : "fa-copy"}`}></i>
          </button>
        </div>
      </div>

      <div className={styles["top-bar-center"]}>
        <h1 className={styles.title} title={title}>
          {title}
        </h1>
      </div>

      <div className={styles["top-bar-right"]}>
        {summaryActive && (
          <div
            role="status"
            aria-label="This meeting is being captured for an AI summary"
            title="Captions & chat are being captured for an AI summary"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "4px 10px",
              borderRadius: "999px",
              background: "rgba(239, 68, 68, 0.12)",
              color: "#ef4444",
              fontSize: "13px",
              fontWeight: 600,
              whiteSpace: "nowrap",
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: "8px",
                height: "8px",
                borderRadius: "50%",
                background: "#ef4444",
              }}
            />
            Capturing for summary
          </div>
        )}
        {raisedHands.length > 0 && (
          <div className={styles["hand-badge-wrapper"]}>
            <div
              className={styles["hand-badge"]}
              role="status"
              aria-label={`${raisedHands.length} hand${raisedHands.length > 1 ? "s" : ""} raised`}
            >
              <i className="fa-solid fa-hand" aria-hidden="true"></i>
              <span className={styles["hand-badge-name"]}>{raisedHands[0].name}</span>
              {raisedHands.length > 1 && (
                <span className={styles["hand-badge-count"]}>+{raisedHands.length - 1}</span>
              )}
            </div>

            {raisedHands.length > 1 && (
              <div className={styles["hand-popover"]} role="dialog" aria-label="Raised hands">
                <div className={styles["waiting-card"]}>
                  <div className={styles["waiting-title"]}>Raised hands</div>
                  <div className={styles["waiting-list"]}>
                    {raisedHands.map((h) => (
                      <div key={h.identity} className={styles["hand-row"]}>
                        <div className={styles["hand-avatar"]}>
                          {h.avatarUrl ? (
                            <img src={h.avatarUrl} alt={h.name} />
                          ) : (
                            h.name.charAt(0).toUpperCase()
                          )}
                        </div>
                        <span className={styles["waiting-name"]}>{h.name}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        <div
          className={styles["participants-wrapper"]}
          ref={dropdownRef}
          onMouseEnter={() => showWaiting && setIsDropdownOpen(true)}
          onMouseLeave={() => setIsDropdownOpen(false)}
        >
          <button
            className={styles["participants-btn"]}
            onClick={onParticipantsClick}
            aria-label={
              showWaiting
                ? `${participantCount} participants, ${waitingParticipants.length} waiting to join`
                : `${participantCount} participants`
            }
          >
            {Participants_SVG}
            <span className={styles["participant-count"]}>{participantCount}</span>
            {showWaiting && (
              <span className={styles["waiting-count-badge"]} aria-hidden="true">
                {waitingParticipants.length}
              </span>
            )}
          </button>

          {showWaiting && (
            <div
              className={`${styles["waiting-popover"]} ${isDropdownOpen ? styles["popover-open"] : ""}`}
              role="dialog"
              aria-label="Waiting participants"
            >
              <div className={styles["waiting-card"]}>
                <div className={styles["waiting-title"]}>Waiting to join</div>
                <div className={styles["waiting-list"]}>
                  {visibleWaiting.map((p) => (
                    <div key={p.participantId} className={styles["waiting-row"]}>
                      <span className={styles["waiting-name"]} title={p.user.name}>
                        {p.user.name}
                      </span>
                      <div className={styles["waiting-actions"]}>
                        <button
                          type="button"
                          className={styles["btn-admit"]}
                          disabled={pendingId === p.user.id}
                          onClick={() => void handleAction(p.user.id, true)}
                        >
                          Admit
                        </button>
                        <button
                          type="button"
                          className={styles["btn-deny"]}
                          disabled={pendingId === p.user.id}
                          onClick={() => void handleAction(p.user.id, false)}
                        >
                          Deny
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                {hasMoreWaiting && (
                  <button
                    type="button"
                    className={styles["waiting-show-all"]}
                    onClick={() => {
                      setIsDropdownOpen(false);
                      onParticipantsClick();
                    }}
                  >
                    Show all ({waitingParticipants.length})
                  </button>
                )}
                {waitingParticipants.length > 1 && (
                  <div className={styles["waiting-bulk-actions"]}>
                    <button
                      type="button"
                      className={styles["btn-deny-all"]}
                      onClick={() => void handleActionAll(false)}
                    >
                      Deny All
                    </button>
                    <button
                      type="button"
                      className={styles["btn-admit-all"]}
                      onClick={() => void handleActionAll(true)}
                    >
                      Admit All
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
