// ─── Meeting Event Types ─────────────────────────────────────────────────────
// After LiveKit migration, only MEETING_ENDED is used via STOMP.
// All other events (joins, leaves, media state, hand raise) are handled natively
// by LiveKit's participant events.

export type MeetingEventType = 
  | "PARTICIPANT_JOINED"
  | "PARTICIPANT_LEFT"
  | "MEETING_STARTED"
  | "MEETING_ENDED";

export const MeetingEventType = {
  PARTICIPANT_JOINED: "PARTICIPANT_JOINED" as MeetingEventType,
  PARTICIPANT_LEFT: "PARTICIPANT_LEFT" as MeetingEventType,
  MEETING_STARTED: "MEETING_STARTED" as MeetingEventType,
  MEETING_ENDED: "MEETING_ENDED" as MeetingEventType,
};

export type MeetingStatus = "SCHEDULED" | "ACTIVE" | "ENDED";

export type MeetingType = "INSTANT" | "SCHEDULED";

export type ParticipantRole = "HOST" | "GUEST" | "PARTICIPANT";

// REST Response types
export interface UserSummaryResponse {
  id: number;
  username: string;
  email: string;
}

export interface MeetingSettings {
  waitingRoomEnabled?: boolean;
  muteOnJoin?: boolean;
  chatEnabled?: boolean;
  screenShareEnabled?: boolean;
  maxParticipants?: number;
}

export interface MeetingCreatedResponse {
  meetingId: number;
  meetingCode: string;
  title: string;
  hostName: string;
  type: string;
  scheduledStartTime: string;
  joinUrl: string;
  settings: MeetingSettings;
}

export interface MeetingParticipantResponse {
  participantId: number;
  user: UserSummaryResponse;
  role: ParticipantRole;
  joinedAt: string;
  leftAt: string | null;
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenSharing: boolean;
  handRaised: boolean;
}

export interface ChatMessageResponse {
  id: number;
  senderId: number;
  senderName: string;
  message: string;
  sentAt: string;
}

export interface MeetingDetailResponse {
  id: number;
  meetingCode: string;
  host: UserSummaryResponse;
  title: string;
  description: string;
  type: MeetingType;
  startTime: string;
  endTime: string;
  actualStartTime: string;
  actualEndTime: string;
  status: MeetingStatus;
  createdAt: string;
  settings: MeetingSettings;
  participants: MeetingParticipantResponse[];
  recordings: unknown[];
  summaries: unknown[];
  chatMessages: ChatMessageResponse[];
}

export interface MeetingResponse {
  id: number;
  meetingCode: string;
  host: UserSummaryResponse;
  title: string;
  description?: string;
  type: MeetingType;
  status: MeetingStatus;
  /** Scheduled start time — null for instant meetings */
  startTime?: string;
  /** Scheduled end time — null for instant meetings */
  endTime?: string;
  /** When the meeting actually started */
  actualStartTime?: string;
  createdAt: string;
  participantCount: number;
}

// Request types
export interface CreateInstantMeetingRequest {
  title?: string;
  description?: string;
  settings?: MeetingSettings;
}

export interface CreateScheduledMeetingRequest {
  title: string;
  description?: string;
  scheduledStartTime: string;
  scheduledEndTime: string;
  settings?: MeetingSettings;
}

// STOMP message types (only chat remains — signaling removed with LiveKit migration)
export interface ChatMessageRequest {
  message: string;
}

export interface MeetingEventMessage {
  type: MeetingEventType;
  userId: number;
  username: string;
  data: unknown;
  timestamp: string;
}
