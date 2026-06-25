import type { Language } from "../../../../types/language.types";
import type { MeetingAccessType } from "../../../../types/meeting.types";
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

/** Pre-join device selector state + handlers, bundled so JoinSettings takes one prop. */
export interface DeviceEditorState {
  audioDevices: MediaDeviceInfo[];
  videoDevices: MediaDeviceInfo[];
  audioOutputDevices: MediaDeviceInfo[];
  selectedAudioId: string;
  selectedVideoId: string;
  selectedOutputId: string;
  onAudioDeviceChange: (deviceId: string) => void;
  onVideoDeviceChange: (deviceId: string) => void;
  onAudioOutputChange: (deviceId: string) => void;
}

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
  accessType: MeetingAccessType;
  joinStatus: JoinStatus;
  statusMessage: string | null;
  deviceEditor: DeviceEditorState;
  languageEditor: LanguageEditorState;
  onJoin: () => void;
}

/** Human label for a device, falling back to a generic name before labels are granted. */
const deviceLabel = (device: MediaDeviceInfo, fallback: string, index: number): string =>
  device.label || `${fallback} ${index + 1}`;

const JoinSettings = ({
  isJoinDisabled,
  isHost,
  isRejoin,
  accessType,
  joinStatus,
  statusMessage,
  deviceEditor,
  languageEditor,
  onJoin,
}: JoinSettingsProps) => {
  const isBusy = joinStatus === "joining";
  const {
    audioDevices,
    videoDevices,
    audioOutputDevices,
    selectedAudioId,
    selectedVideoId,
    selectedOutputId,
    onAudioDeviceChange,
    onVideoDeviceChange,
    onAudioOutputChange,
  } = deviceEditor;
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
        : accessType === "OPEN"
          ? "Join"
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
          <select
            value={selectedAudioId}
            disabled={isBusy || audioDevices.length === 0}
            onChange={(event) => onAudioDeviceChange(event.target.value)}
          >
            {audioDevices.length === 0 && <option value="">Default Microphone</option>}
            {audioDevices.map((device, index) => (
              <option key={device.deviceId} value={device.deviceId}>
                {deviceLabel(device, "Microphone", index)}
              </option>
            ))}
          </select>
        </div>
        <div className={styles["device-row"]}>
          <i className="fa-solid fa-video"></i>
          <select
            value={selectedVideoId}
            disabled={isBusy || videoDevices.length === 0}
            onChange={(event) => onVideoDeviceChange(event.target.value)}
          >
            {videoDevices.length === 0 && <option value="">Default Camera</option>}
            {videoDevices.map((device, index) => (
              <option key={device.deviceId} value={device.deviceId}>
                {deviceLabel(device, "Camera", index)}
              </option>
            ))}
          </select>
        </div>
        {audioOutputDevices.length > 0 && (
          <div className={styles["device-row"]}>
            <i className="fa-solid fa-volume-high"></i>
            <select
              value={selectedOutputId}
              disabled={isBusy}
              onChange={(event) => onAudioOutputChange(event.target.value)}
            >
              {audioOutputDevices.map((device, index) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {deviceLabel(device, "Speaker", index)}
                </option>
              ))}
            </select>
          </div>
        )}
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
