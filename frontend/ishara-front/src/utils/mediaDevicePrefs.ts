/**
 * Persisted preferred input devices, shared across the pre-join lobby and the in-meeting
 * room so a device picked in one place carries over to the other (and across reloads).
 * LiveKit does not persist device selection itself, so we keep it in localStorage.
 */

const AUDIO_KEY = "ishara.preferredAudioInput";
const VIDEO_KEY = "ishara.preferredVideoInput";
const OUTPUT_KEY = "ishara.preferredAudioOutput";

function read(key: string): string | undefined {
  try {
    return localStorage.getItem(key) ?? undefined;
  } catch {
    return undefined;
  }
}

function write(key: string, deviceId: string | undefined): void {
  try {
    if (deviceId) localStorage.setItem(key, deviceId);
    else localStorage.removeItem(key);
  } catch {
    // Ignore storage failures (private mode, quota) — selection just won't persist.
  }
}

export const getPreferredAudioInput = (): string | undefined => read(AUDIO_KEY);
export const getPreferredVideoInput = (): string | undefined => read(VIDEO_KEY);
export const getPreferredAudioOutput = (): string | undefined => read(OUTPUT_KEY);
export const setPreferredAudioInput = (deviceId: string | undefined): void => write(AUDIO_KEY, deviceId);
export const setPreferredVideoInput = (deviceId: string | undefined): void => write(VIDEO_KEY, deviceId);
export const setPreferredAudioOutput = (deviceId: string | undefined): void => write(OUTPUT_KEY, deviceId);
