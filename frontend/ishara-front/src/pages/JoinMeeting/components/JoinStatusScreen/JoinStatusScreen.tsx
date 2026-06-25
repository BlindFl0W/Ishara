import { useEffect, useState } from "react";
import styles from "./JoinStatusScreen.module.css";
import type { JoinStatus } from "../JoinSettings/JoinSettings";

type StatusScreenStatus = Extract<
  JoinStatus,
  "waiting" | "waiting_for_host" | "denied" | "blocked" | "ended"
>;

interface JoinStatusScreenProps {
  status: StatusScreenStatus;
  message: string | null;
  retryAfterSeconds?: number | null;
  /** Called from waiting / waiting_for_host (cancels the knock when waiting). */
  onLeave: () => void;
  /** Called from denied / blocked / ended. */
  onBackToDashboard: () => void;
}

const DENIED_REDIRECT_SECONDS = 60;

const TITLES: Record<StatusScreenStatus, string> = {
  waiting: "Waiting to be admitted",
  waiting_for_host: "Waiting for the host",
  denied: "Request declined",
  blocked: "Too many attempts",
  ended: "Meeting ended",
};

export default function JoinStatusScreen({
  status,
  message,
  retryAfterSeconds,
  onLeave,
  onBackToDashboard,
}: JoinStatusScreenProps) {
  const isWaiting = status === "waiting" || status === "waiting_for_host";
  const [countdown, setCountdown] = useState(DENIED_REDIRECT_SECONDS);

  // Auto-redirect to the dashboard 60s after a denial.
  useEffect(() => {
    if (status !== "denied") return;
    setCountdown(DENIED_REDIRECT_SECONDS);
    const id = window.setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          onBackToDashboard();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [status, onBackToDashboard]);

  const defaultMessages: Record<StatusScreenStatus, string> = {
    waiting: "The host has been notified. You'll join automatically once you're admitted.",
    waiting_for_host:
      "The meeting hasn't started yet. You'll join automatically once the host begins.",
    denied: "The host declined your request to join this meeting.",
    blocked: retryAfterSeconds
      ? `Too many attempts. Try again in about ${Math.ceil(retryAfterSeconds / 60)} minute(s).`
      : "You're temporarily blocked from knocking. Please try again later.",
    ended: "This meeting has ended.",
  };

  const iconClass =
    status === "ended"
      ? "fa-solid fa-circle-xmark"
      : status === "blocked"
        ? "fa-solid fa-hourglass-half"
        : "fa-solid fa-ban";

  return (
    <div className={styles["status-card"]}>
      <div className={styles["status-icon"]}>
        {isWaiting ? (
          <span className={styles.spinner} aria-hidden="true" />
        ) : (
          <i className={iconClass} aria-hidden="true" />
        )}
      </div>

      <div className={styles["status-text"]}>
        <h2>{TITLES[status]}</h2>
        <p>{message || defaultMessages[status]}</p>
        {status === "denied" && (
          <p className={styles["status-subtle"]}>Returning to your dashboard in {countdown}s…</p>
        )}
      </div>

      {isWaiting ? (
        <button type="button" className={styles["btn-leave"]} onClick={onLeave}>
          Leave
        </button>
      ) : (
        <button type="button" className={styles["btn-dashboard"]} onClick={onBackToDashboard}>
          Back to Dashboard
        </button>
      )}
    </div>
  );
}
