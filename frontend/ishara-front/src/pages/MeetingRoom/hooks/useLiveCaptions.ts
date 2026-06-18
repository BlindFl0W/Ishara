import { useEffect, useRef, useState } from "react";
import { useRoomContext } from "@livekit/components-react";
import {
  RoomEvent,
  type Participant,
  type TranscriptionSegment,
  type TrackPublication,
} from "livekit-client";
import type { LiveCaptionSegment } from "../../../utils/captionSegments";
import { parseParticipantMetadata } from "../../../utils/livekitMetadata";

const MAX_SEGMENTS = 50;

/**
 * Collect live caption segments from LiveKit.
 *
 * The caption agent forwards segments via `publish_transcription`, which the
 * server delivers on `RoomEvent.TranscriptionReceived` — not the text-stream
 * (`lk.transcription`) path that `useTranscriptions()` reads. We listen to that
 * event directly and resolve the speaker name from the participant identity.
 *
 * Segments are keyed by id so interim updates replace their earlier version in
 * place; the mock backend emits a fresh id per line, so each line is distinct.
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
      received: TranscriptionSegment[],
      participant?: Participant,
      _publication?: TrackPublication,
    ) => {
      const identity = participant?.identity ?? "";
      const spokenLanguageCode =
        parseParticipantMetadata(participant?.metadata).spokenLanguageCode ?? null;
      setSegments((prev) => {
        const byId = new Map(prev.map((s) => [s.id, s]));
        for (const seg of received) {
          if (!seg.text?.trim()) continue;
          byId.set(seg.id, {
            id: seg.id,
            text: seg.text,
            speakerIdentity: identity,
            speakerName: resolveRef.current(identity) || "Participant",
            spokenLanguageCode,
          });
        }
        return Array.from(byId.values()).slice(-MAX_SEGMENTS);
      });
    };

    room.on(RoomEvent.TranscriptionReceived, handle);
    return () => {
      room.off(RoomEvent.TranscriptionReceived, handle);
    };
  }, [room]);

  return segments;
}
