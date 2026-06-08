import styles from "./JoinSettings.module.css";

export type JoinStatus = "idle" | "joining" | "waiting" | "denied" | "error";

interface JoinSettingsProps {
  displayName: string;
  setDisplayName: (name: string) => void;
  isJoinDisabled: boolean;
  joinStatus: JoinStatus;
  statusMessage: string | null;
  onJoin: () => void;
}

const JoinSettings = ({
  displayName,
  setDisplayName,
  isJoinDisabled,
  joinStatus,
  statusMessage,
  onJoin,
}: JoinSettingsProps) => {
  const isBusy = joinStatus === "joining" || joinStatus === "waiting";
  const buttonLabel =
    joinStatus === "joining"
      ? "Joining..."
      : joinStatus === "waiting"
        ? "Waiting for host"
        : "Join Now";

  return (
    <div className={styles["join-options-card"]}>
      <div className={styles["card-header"]}>
        <h2>Ready to join?</h2>
        <p>Check your settings below</p>
      </div>

      <div className="form-group">
        <label
          style={{
            display: "block",
            marginBottom: "8px",
            color: "#9ca3af",
            fontSize: "14px",
          }}
        >
          Display Name
        </label>
        <div className={styles["input-wrapper"]}>
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Enter your name"
            maxLength={30}
          />
        </div>
      </div>

      <div className={styles["device-settings"]}>
        <div className={styles["device-row"]}>
          <i className="fa-solid fa-microphone"></i>
          <select defaultValue="Default Microphone">
            <option>Default Microphone</option>
            <option>External Mic (USB)</option>
          </select>
        </div>
        <div className={styles["device-row"]}>
          <i className="fa-solid fa-video"></i>
          <select defaultValue="FaceTime Camera">
            <option>FaceTime Camera</option>
            <option>OBS Virtual Camera</option>
          </select>
        </div>
      </div>

      {statusMessage && (
        <div className={`${styles["join-status"]} ${styles[`join-status--${joinStatus}`]}`}>
          {statusMessage}
        </div>
      )}

      <button
        type="button"
        className={`btn btn--primary ${styles["btn--full"]}`}
        disabled={isJoinDisabled || isBusy}
        onClick={onJoin}
      >
        {buttonLabel}
      </button>
    </div>
  );
};

export default JoinSettings;
