/**
 * Tiny WebAudio sound cues for the meeting room — no audio assets, generated on the fly.
 * Each cue is a short sequence of sine tones with a quick attack and exponential release.
 */

type Note = [freqHz: number, startSec: number, durationSec: number];

function playNotes(notes: Note[], peakGain = 0.12): void {
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;

    const ctx = new Ctor();
    const now = ctx.currentTime;
    let end = 0;

    notes.forEach(([freq, start, dur]) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      osc.connect(gain);
      gain.connect(ctx.destination);

      const t0 = now + start;
      const t1 = t0 + dur;
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime(peakGain, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t1);
      osc.start(t0);
      osc.stop(t1 + 0.02);
      end = Math.max(end, t1);
    });

    window.setTimeout(() => void ctx.close(), (end + 0.1) * 1000);
  } catch {
    // WebAudio unavailable — silently skip.
  }
}

/** Ascending, welcoming — played locally when the user joins a meeting. */
export function playJoinSound(): void {
  playNotes([
    [587.33, 0, 0.12], // D5
    [880, 0.1, 0.18], // A5
  ]);
}

/** Descending, soft — played locally when the user leaves a meeting. */
export function playLeaveSound(): void {
  playNotes([
    [587.33, 0, 0.12], // D5
    [392, 0.1, 0.2], // G4
  ]);
}

/** Gentle double-tap — played when a participant raises their hand. */
export function playHandRaiseSound(): void {
  playNotes(
    [
      [784, 0, 0.08], // G5
      [1046.5, 0.09, 0.14], // C6
    ],
    0.1,
  );
}
