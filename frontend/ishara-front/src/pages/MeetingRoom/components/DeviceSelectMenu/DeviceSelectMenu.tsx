import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useMediaDeviceSelect } from "@livekit/components-react";
import styles from "./DeviceSelectMenu.module.css";
import {
  setPreferredAudioInput,
  setPreferredVideoInput,
  setPreferredAudioOutput,
} from "../../../../utils/mediaDevicePrefs";

type DeviceKind = "audioinput" | "videoinput" | "audiooutput";

interface DeviceSelectMenuProps {
  kind: DeviceKind;
  /** Disable the trigger when the device is locked (e.g. host-muted mic). */
  disabled?: boolean;
  /**
   * Standalone-button trigger (used for the speaker, which has no paired toggle button).
   * When omitted, a compact caret is rendered to sit next to the mic/camera button.
   */
  triggerIcon?: ReactNode;
  triggerClassName?: string;
  triggerTooltip?: string;
}

const fallbackLabel = (kind: DeviceKind) =>
  kind === "audioinput" ? "Microphone" : kind === "videoinput" ? "Camera" : "Speaker";

const persistPreference = (kind: DeviceKind, deviceId: string) => {
  if (kind === "audioinput") setPreferredAudioInput(deviceId);
  else if (kind === "videoinput") setPreferredVideoInput(deviceId);
  else setPreferredAudioOutput(deviceId);
};

/**
 * Google-Meet-style caret that sits next to the mic/camera button and opens a menu of
 * available input devices. Switching republishes via LiveKit and persists the choice so
 * it carries across reloads and into the pre-join lobby.
 */
export default function DeviceSelectMenu({
  kind,
  disabled = false,
  triggerIcon,
  triggerClassName,
  triggerTooltip,
}: DeviceSelectMenuProps) {
  const { devices, activeDeviceId, setActiveMediaDevice } = useMediaDeviceSelect({ kind });
  const [isOpen, setIsOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onClickOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [isOpen]);

  const handleSelect = async (deviceId: string) => {
    setIsOpen(false);
    try {
      await setActiveMediaDevice(deviceId);
      persistPreference(kind, deviceId);
    } catch (err) {
      console.warn(`Failed to switch ${kind}`, err);
    }
  };

  const tooltip = triggerTooltip ?? `Change ${fallbackLabel(kind).toLowerCase()}`;

  return (
    <div className={!triggerIcon ? styles.caretWrapper : styles.standaloneWrapper} ref={wrapperRef}>
      <button
        type="button"
        className={triggerIcon ? triggerClassName : styles.caret}
        {...(!triggerIcon && { "data-tooltip": tooltip })}
        aria-label={tooltip}
        aria-expanded={isOpen}
        disabled={disabled || devices.length === 0}
        onClick={() => setIsOpen((open) => !open)}
      >
        {triggerIcon ?? <i className="fa-solid fa-chevron-up"></i>}
      </button>

      {isOpen && (
        <div className={styles.menu} role="menu">
          {devices.map((device, index) => {
            const active = device.deviceId === activeDeviceId;
            return (
              <button
                key={device.deviceId}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                className={`${styles.item} ${active ? styles.active : ""}`}
                onClick={() => void handleSelect(device.deviceId)}
              >
                <i className={`fa-solid fa-check ${styles.check} ${active ? "" : styles.hidden}`}></i>
                <span className={styles.label}>
                  {device.label || `${fallbackLabel(kind)} ${index + 1}`}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
