import type { TextStreamData } from "@livekit/components-react";

export interface LiveCaptionSegment {
  id: string;
  text: string;
  speakerIdentity: string;
  speakerName: string;
}

/**
 * Map raw LiveKit transcription stream data into display segments,
 * resolving the speaker name from the participant identity.
 */
export function mapTranscriptions(
  transcriptions: TextStreamData[],
  resolveName: (identity: string) => string,
  limit = 50,
): LiveCaptionSegment[] {
  return transcriptions
    .map((t, i) => {
      const identity = t.participantInfo?.identity ?? "";
      return {
        id: t.streamInfo?.id ?? String(i),
        text: t.text ?? "",
        speakerIdentity: identity,
        speakerName: resolveName(identity) || "Participant",
      };
    })
    .filter((s) => s.text.trim().length > 0)
    .slice(-limit);
}
