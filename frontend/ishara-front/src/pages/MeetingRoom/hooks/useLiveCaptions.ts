import { useEffect, useRef, useState } from "react";
import { useRoomContext } from "@livekit/components-react";
import { RoomEvent, type Participant } from "livekit-client";
import type { LiveCaptionSegment } from "../../../utils/captionSegments";

const MAX_SEGMENTS = 50;
const CAPTIONS_TOPIC = "captions";
const SIGN_TEXT_TOPIC = "sign-text";

/** Shape of the JSON payload the caption agent publishes on the "captions" data topic. */
interface CaptionDataMessage {
  id: string;
  text: string;
  speakerIdentity: string;
  final?: boolean;
  spokenLanguageCode?: string | null;
}

/**
 * Shape of the JSON payload the sign-agent publishes on the "sign-text" data topic.
 *
 * Intentionally compatible with CaptionDataMessage so both can be merged into the
 * same LiveCaptionSegment[] array. The extra `signerTag` field ("ArSL") is used
 * to append a language badge to the signer's display name, e.g. "Ahmed [ArSL]".
 */
interface SignTextDataMessage {
  id: string;
  text: string;
  speakerIdentity: string;   // the signer's user identity (numeric string)
  signerTag: string;         // e.g. "ArSL" — appended as "[ArSL]" to the display name
  final?: boolean;
  seq?: number;
}

/**
 * Collect live caption AND sign-language segments from LiveKit.
 *
 * Listens on two topics and merges both streams into the same segment array:
 *
 * 1. **"captions"** — speech captions from the caption-agent (existing behaviour).
 *    Segments rendered with the speaker's plain display name.
 *
 * 2. **"sign-text"** — sign translations from the sign-agent.
 *    Segments rendered with the signer's display name + language badge,
 *    e.g. "Ahmed [ArSL]".  Only delivered when `captionsOpen=true` is set in
 *    the participant's LiveKit metadata (the same flag the caption-agent uses).
 *
 * Segments from both topics are keyed by `id` so interim updates replace their
 * earlier version in place. The merged array is capped at MAX_SEGMENTS.
 */
export function useLiveCaptions(
  resolveName: (identity: string) => string,
): LiveCaptionSegment[] {
  const room = useRoomContext();
  const [segments, setSegments] = useState<LiveCaptionSegment[]>([]);
  // Keep the latest resolver without resubscribing the room listener.
  const resolveRef = useRef(resolveName);
  resolveRef.current = resolveName;

  useEffect(() => {
    if (!room) return undefined;

    const handle = (
      payload: Uint8Array,
      _participant?: Participant,
      _kind?: unknown,
      topic?: string,
    ) => {
      // ── Speech captions (existing) ────────────────────────────────────────
      if (topic === CAPTIONS_TOPIC) {
        let msg: CaptionDataMessage;
        try {
          msg = JSON.parse(new TextDecoder().decode(payload)) as CaptionDataMessage;
        } catch {
          return;
        }
        if (!msg?.id || !msg.text?.trim()) return;
        setSegments((prev) => {
          const byId = new Map(prev.map((s) => [s.id, s]));
          byId.set(msg.id, {
            id: msg.id,
            text: msg.text,
            speakerIdentity: msg.speakerIdentity,
            speakerName: resolveRef.current(msg.speakerIdentity) || "Participant",
            spokenLanguageCode: msg.spokenLanguageCode ?? null,
          });
          return Array.from(byId.values()).slice(-MAX_SEGMENTS);
        });
        return;
      }

      // ── Sign translations — merged with "Name [ArSL]" badge ──────────────
      if (topic === SIGN_TEXT_TOPIC) {
        let msg: SignTextDataMessage;
        try {
          msg = JSON.parse(new TextDecoder().decode(payload)) as SignTextDataMessage;
        } catch {
          return;
        }
        if (!msg?.id || !msg.text?.trim()) return;
        const baseName = resolveRef.current(msg.speakerIdentity) || "Participant";
        const tag = msg.signerTag ?? "Sign";
        setSegments((prev) => {
          const byId = new Map(prev.map((s) => [s.id, s]));
          byId.set(msg.id, {
            id: msg.id,
            text: msg.text,
            speakerIdentity: msg.speakerIdentity,
            // The [ArSL] tag distinguishes sign output from speech in the same panel.
            speakerName: `${baseName} [${tag}]`,
            // Pass the tag (e.g. "ArSL") as the language code so Arabic sign language
            // (which starts with "AR") gets RTL alignment in the CaptionsPanel.
            spokenLanguageCode: tag,
          });
          return Array.from(byId.values()).slice(-MAX_SEGMENTS);
        });
      }
    };

    room.on(RoomEvent.DataReceived, handle);
    return () => {
      room.off(RoomEvent.DataReceived, handle);
    };
  }, [room]);

  return segments;
}
