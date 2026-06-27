export interface ParticipantMetadata {
  handRaised?: boolean;
  signLanguageCode?: string | null;
  captionLanguageCode?: string | null;
  /** The language the participant speaks; selects the ASR model for their audio. */
  spokenLanguageCode?: string | null;
  /** True while this participant has the captions panel open; the agent delivers
   * caption data only to participants with this flag set. */
  captionsOpen?: boolean;
}

export interface RoomMetadata {
  spotlight?: string;
  forcedMuted?: string[];
  chatEnabled?: boolean;
  screenShareEnabled?: boolean;
  reactionsEnabled?: boolean;
  micEnabled?: boolean;
  cameraEnabled?: boolean;
  hostJoinFirst?: boolean;
  /** Set by the backend's caption demand gate; tells the caption agent to run ASR. */
  captionsActive?: boolean;
  /** Set by the backend while the host has summarization enabled; drives the "capturing for
   * summary" indicator shown to every participant. */
  summaryActive?: boolean;
}

export interface ReactionPayload {
  emoji: string;
  senderName: string;
}

export function parseParticipantMetadata(raw: string | undefined): ParticipantMetadata {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as ParticipantMetadata;
  } catch {
    return {};
  }
}

export function parseRoomMetadata(raw: string | undefined): RoomMetadata {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as RoomMetadata;
  } catch {
    return {};
  }
}
