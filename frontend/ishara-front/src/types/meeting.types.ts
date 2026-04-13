export type MeetingEventType = 
  | "PARTICIPANT_JOINED"
  | "PARTICIPANT_LEFT"
  | "MEETING_STARTED"
  | "MEETING_ENDED"
  | "MEDIA_STATE_CHANGED"
  | "HAND_RAISED"
  | "HAND_LOWERED"
  | "SCREEN_SHARE_STARTED"
  | "SCREEN_SHARE_STOPPED";

export const MeetingEventType = {
  PARTICIPANT_JOINED: "PARTICIPANT_JOINED" as MeetingEventType,
  PARTICIPANT_LEFT: "PARTICIPANT_LEFT" as MeetingEventType,
  MEETING_STARTED: "MEETING_STARTED" as MeetingEventType,
  MEETING_ENDED: "MEETING_ENDED" as MeetingEventType,
  MEDIA_STATE_CHANGED: "MEDIA_STATE_CHANGED" as MeetingEventType,
  HAND_RAISED: "HAND_RAISED" as MeetingEventType,
  HAND_LOWERED: "HAND_LOWERED" as MeetingEventType,
  SCREEN_SHARE_STARTED: "SCREEN_SHARE_STARTED" as MeetingEventType,
  SCREEN_SHARE_STOPPED: "SCREEN_SHARE_STOPPED" as MeetingEventType,
};

export type SignalType = "OFFER" | "ANSWER" | "ICE_CANDIDATE";
export const SignalType = {
  OFFER: "OFFER" as SignalType,
  ANSWER: "ANSWER" as SignalType,
  ICE_CANDIDATE: "ICE_CANDIDATE" as SignalType
};

export type MeetingStatus = "SCHEDULED" | "ACTIVE" | "ENDED";

export type MeetingType = "INSTANT" | "SCHEDULED";

export type ParticipantRole = "HOST" | "GUEST";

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
  leftAt: string;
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
  recordings: unknown[]; // Or appropriate RecordingResponse type if needed
  summaries: unknown[]; // Or appropriate SummaryResponse type if needed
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

export interface IceServerConfig {
  urls: string;
  username?: string;
  credential?: string;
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

// STOMP message types
export interface SignalMessage {
  type: SignalType;
  targetUserId: number;
  payload: unknown;
  senderUserId?: number;
}

export interface MediaStateMessage {
  audioEnabled?: boolean | null;
  videoEnabled?: boolean | null;
  screenSharing?: boolean | null;
}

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
