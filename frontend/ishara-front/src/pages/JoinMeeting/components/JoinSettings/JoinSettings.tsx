import type { Language } from "../../../../types/language.types";
import styles from "./JoinSettings.module.css";

export type JoinStatus =
  | "idle"
  | "joining"
  | "waiting"
  | "waiting_for_host"
  | "denied"
  | "ended"
  | "blocked"
  | "error";

/** Pre-join language editor state + handlers, bundled so JoinSettings takes one prop. */
export interface LanguageEditorState {
  signLanguages: Language[];
  captionLanguages: Language[];
  spokenLanguages: Language[];
  signLanguageCode: string;
  captionLanguageCode: string;
  spokenLanguageCode: string;
  rememberLanguages: boolean;
  isLoading: boolean;
  onSignLanguageChange: (code: string) => void;
  onCaptionLanguageChange: (code: string) => void;
  onSpokenLanguageChange: (code: string) => void;
  onRememberLanguagesChange: (remember: boolean) => void;
}

interface JoinSettingsProps {
  isJoinDisabled: boolean;
  isHost: boolean;
  isRejoin: boolean;
  joinStatus: JoinStatus;
  statusMessage: string | null;
  languageEditor: LanguageEditorState;
  onJoin: () => void;
}

const JoinSettings = ({
  isJoinDisabled,
  isHost,
  isRejoin,
  joinStatus,
  statusMessage,
  languageEditor,
  onJoin,
}: JoinSettingsProps) => {
  const isBusy = joinStatus === "joining";
  const {
    signLanguages,
    captionLanguages,
    spokenLanguages,
    signLanguageCode,
    captionLanguageCode,
    spokenLanguageCode,
    rememberLanguages,
    isLoading: languagesLoading,
    onSignLanguageChange,
    onCaptionLanguageChange,
    onSpokenLanguageChange,
    onRememberLanguagesChange,
  } = languageEditor;
  const languagesDisabled = languagesLoading || isBusy;
  // Spoken + caption are required; sign is optional.
  const languagesIncomplete = !spokenLanguageCode || !captionLanguageCode;
  const buttonLabel = isRejoin
    ? isBusy
      ? "Rejoining..."
      : "Rejoin"
    : isBusy
      ? isHost
        ? "Starting..."
        : "Joining..."
      : isHost
        ? "Start meeting"
        : "Ask to join";

  return (
    <div className={styles["join-options-card"]}>
      <div className={styles["card-header"]}>
        <h2>Ready to join?</h2>
        <p>Check your settings below</p>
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

      <div className={styles["language-settings"]}>
        <span className={styles["language-settings-title"]}>Languages</span>

        <div className={styles["language-field"]}>
          <label htmlFor="joinSpokenLanguage">Spoken language</label>
          <select
            id="joinSpokenLanguage"
            value={spokenLanguageCode}
            disabled={languagesDisabled}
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

        <div className={styles["language-field"]}>
          <label htmlFor="joinCaptionLanguage">Caption language</label>
          <select
            id="joinCaptionLanguage"
            value={captionLanguageCode}
            disabled={languagesDisabled}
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

        <div className={styles["language-field"]}>
          <label htmlFor="joinSignLanguage">Sign language</label>
          <select
            id="joinSignLanguage"
            value={signLanguageCode}
            disabled={languagesDisabled}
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

        <label className={styles["remember-row"]}>
          <input
            type="checkbox"
            checked={rememberLanguages}
            disabled={languagesDisabled}
            onChange={(event) => onRememberLanguagesChange(event.target.checked)}
          />
          <span>Remember these languages for next time</span>
        </label>
      </div>

      {statusMessage && (
        <div className={`${styles["join-status"]} ${styles[`join-status--${joinStatus}`]}`}>
          {statusMessage}
        </div>
      )}

      <button
        type="button"
        className={`btn btn--primary ${styles["btn--full"]}`}
        disabled={isJoinDisabled || isBusy || languagesIncomplete}
        onClick={onJoin}
      >
        {buttonLabel}
      </button>
    </div>
  );
};

export default JoinSettings;
