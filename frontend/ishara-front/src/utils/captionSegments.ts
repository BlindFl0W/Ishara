export interface LiveCaptionSegment {
  id: string;
  text: string;
  speakerIdentity: string;
  speakerName: string;
  /** The speaker's spoken language (e.g. "EN", "EGY"); drives caption alignment. */
  spokenLanguageCode?: string | null;
}

/**
 * A coalesced caption line for one continuous speaking turn. The agent emits a fresh segment
 * every ~2.5s; rather than show a new bubble per chunk (noisy), consecutive segments from the
 * same speaker are merged into one growing line — like Google Meet — until a different speaker
 * talks, at which point a new line begins.
 */
export interface CaptionLine {
  /** Stable key: the id of the first segment that opened this turn. */
  id: string;
  speakerIdentity: string;
  speakerName: string;
  spokenLanguageCode?: string | null;
  text: string;
}

function appendText(prev: string, next: string): string {
  return `${prev} ${next}`.replace(/\s+/g, " ").trim();
}

/** Normalizes a spoken-language code for comparison (`null`/`"en"`/`"EN"` all match). */
function langKey(code: string | null | undefined): string {
  return (code ?? "").toUpperCase();
}

/**
 * Group ordered raw segments into per-speaker turns. The line keeps growing with every word the
 * speaker says (no length cap). A turn also breaks when the speaker's spoken language changes
 * mid-meeting, so the new turn re-renders on the correct side immediately. Pure and immutable —
 * safe to call in a `useMemo` each render.
 */
export function groupCaptionSegments(segments: LiveCaptionSegment[]): CaptionLine[] {
  const lines: CaptionLine[] = [];
  for (const seg of segments) {
    const last = lines[lines.length - 1];
    if (
      last &&
      last.speakerIdentity === seg.speakerIdentity &&
      langKey(last.spokenLanguageCode) === langKey(seg.spokenLanguageCode)
    ) {
      lines[lines.length - 1] = { ...last, text: appendText(last.text, seg.text) };
    } else {
      lines.push({
        id: seg.id,
        speakerIdentity: seg.speakerIdentity,
        speakerName: seg.speakerName,
        spokenLanguageCode: seg.spokenLanguageCode ?? null,
        text: seg.text.trim(),
      });
    }
  }
  return lines;
}
