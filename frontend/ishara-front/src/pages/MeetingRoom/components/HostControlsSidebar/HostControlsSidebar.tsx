import styles from "./HostControlsSidebar.module.css";
import { Close_ICON } from "../MeetingIcons";
import type { RoomMetadata } from "../../../../utils/livekitMetadata";
import type { MeetingAccessType, SummaryLanguage } from "../../../../types/meeting.types";

interface HostControlsSidebarProps {
  isOpen: boolean;
  onClose: () => void;
  screenShareEnabled: boolean;
  reactionsEnabled: boolean;
  micEnabled: boolean;
  cameraEnabled: boolean;
  chatEnabled: boolean;
  hostJoinFirst: boolean;
  accessType: MeetingAccessType;
  summaryEnabled: boolean;
  summaryLanguage: SummaryLanguage;
  onUpdate: (next: Partial<RoomMetadata>) => void;
  onAccessTypeChange: (next: MeetingAccessType) => void;
  onSummaryToggle: (enabled: boolean) => void;
  onSummaryLanguageChange: (next: SummaryLanguage) => void;
}

interface ToggleRowProps {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}

function ToggleRow({ label, description, checked, onChange }: ToggleRowProps) {
  return (
    <label className={styles["toggle-row"]}>
      <span className={styles["toggle-text"]}>
        <span className={styles["toggle-label"]}>{label}</span>
        {description && <span className={styles["toggle-desc"]}>{description}</span>}
      </span>
      <span className={styles["toggle-switch"]}>
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className={styles.slider}></span>
      </span>
    </label>
  );
}

export default function HostControlsSidebar({
  isOpen,
  onClose,
  screenShareEnabled,
  reactionsEnabled,
  micEnabled,
  cameraEnabled,
  chatEnabled,
  hostJoinFirst,
  accessType,
  summaryEnabled,
  summaryLanguage,
  onUpdate,
  onAccessTypeChange,
  onSummaryToggle,
  onSummaryLanguageChange,
}: HostControlsSidebarProps) {
  return (
    <aside className={`${styles.sidebar} ${isOpen ? styles.open : ""}`}>
      <div className={styles["sidebar-header"]}>
        <h2>Host Controls</h2>
        <button className={styles["btn-close-sidebar"]} onClick={onClose} aria-label="Close host controls">
          {Close_ICON}
        </button>
      </div>

      <div className={styles["controls-body"]}>
        <section className={styles.section}>
          <div className={styles["section-title"]}>Meeting Moderation</div>
          <ToggleRow
            label="Allow screen sharing"
            checked={screenShareEnabled}
            onChange={(value) => onUpdate({ screenShareEnabled: value })}
          />
          <ToggleRow
            label="Allow reactions"
            checked={reactionsEnabled}
            onChange={(value) => onUpdate({ reactionsEnabled: value })}
          />
          <ToggleRow
            label="Allow microphone"
            checked={micEnabled}
            onChange={(value) => onUpdate({ micEnabled: value })}
          />
          <ToggleRow
            label="Allow camera"
            checked={cameraEnabled}
            onChange={(value) => onUpdate({ cameraEnabled: value })}
          />
        </section>

        <section className={styles.section}>
          <div className={styles["section-title"]}>Chat Moderation</div>
          <ToggleRow
            label="Allow messages"
            checked={chatEnabled}
            onChange={(value) => onUpdate({ chatEnabled: value })}
          />
        </section>

        <section className={styles.section}>
          <div className={styles["section-title"]}>AI Summary</div>
          <ToggleRow
            label="Generate AI summary"
            description="Captures captions & chat of all participants to summarize after the meeting ends."
            checked={summaryEnabled}
            onChange={onSummaryToggle}
          />

          <div className={styles["radio-group"]}>
            <span className={styles["radio-group-label"]}>Summary language</span>
            <label className={styles["radio-row"]}>
              <input
                type="radio"
                name="summaryLanguage"
                checked={summaryLanguage === "AR"}
                disabled={summaryEnabled}
                onChange={() => onSummaryLanguageChange("AR")}
              />
              <span className={styles["radio-text"]}>
                <span className={styles["radio-label"]}>Arabic</span>
              </span>
            </label>
            <label className={styles["radio-row"]}>
              <input
                type="radio"
                name="summaryLanguage"
                checked={summaryLanguage === "EN"}
                disabled={summaryEnabled}
                onChange={() => onSummaryLanguageChange("EN")}
              />
              <span className={styles["radio-text"]}>
                <span className={styles["radio-label"]}>English</span>
              </span>
            </label>
          </div>
        </section>

        <section className={styles.section}>
          <div className={styles["section-title"]}>Meeting Access</div>
          <ToggleRow
            label="Host must join first"
            description="Participants wait until you start the meeting."
            checked={hostJoinFirst}
            onChange={(value) => onUpdate({ hostJoinFirst: value })}
          />

          <div className={styles["radio-group"]}>
            <span className={styles["radio-group-label"]}>Access type</span>
            <label className={styles["radio-row"]}>
              <input
                type="radio"
                name="accessType"
                checked={accessType === "OPEN"}
                onChange={() => onAccessTypeChange("OPEN")}
              />
              <span className={styles["radio-text"]}>
                <span className={styles["radio-label"]}>Open</span>
                <span className={styles["radio-desc"]}>Anyone with the link joins instantly.</span>
              </span>
            </label>
            <label className={styles["radio-row"]}>
              <input
                type="radio"
                name="accessType"
                checked={accessType === "ADMIT_FIRST"}
                onChange={() => onAccessTypeChange("ADMIT_FIRST")}
              />
              <span className={styles["radio-text"]}>
                <span className={styles["radio-label"]}>Admit first</span>
                <span className={styles["radio-desc"]}>Approve each participant from the waiting room.</span>
              </span>
            </label>
          </div>
        </section>
      </div>
    </aside>
  );
}
