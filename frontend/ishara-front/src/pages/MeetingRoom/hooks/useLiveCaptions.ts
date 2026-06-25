import { useEffect, useRef, useState } from "react";
import { useRoomContext } from "@livekit/components-react";
import { RoomEvent, type Participant } from "livekit-client";
import type { LiveCaptionSegment } from "../../../utils/captionSegments";

const MAX_SEGMENTS = 50;
const CAPTIONS_TOPIC = "captions";

/** Shape of the JSON payload the caption agent publishes on the "captions" data topic. */
interface CaptionDataMessage {
  id: string;
  text: string;
  speakerIdentity: string;
  final?: boolean;
  spokenLanguageCode?: string | null;
}

/**
 * Collect live caption segments from LiveKit.
 *
 * The caption agent delivers segments as targeted data messages (`publish_data` on the
 * `"captions"` topic) addressed only to participants who have their captions panel open, so
 * users with captions closed never receive the stream. We listen on `RoomEvent.DataReceived`,
 * filter by topic, and decode the JSON payload (which carries the speaker identity and spoken
 * language directly, since the data sender is the agent rather than the speaker).
 *
 * Segments are keyed by id so interim updates replace their earlier version in place; the agent
 * emits a fresh id per chunk, so each chunk is distinct and grouped downstream by speaker.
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
      if (topic !== CAPTIONS_TOPIC) return;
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
    };

    room.on(RoomEvent.DataReceived, handle);
    return () => {
      room.off(RoomEvent.DataReceived, handle);
    };
  }, [room]);

  return segments;
}
