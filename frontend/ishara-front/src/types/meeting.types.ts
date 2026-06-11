export type MeetingEventType = 
  | "CHAT_MESSAGE"
  | "PARTICIPANT_WAITING"
  | "PARTICIPANT_ADMITTED"
  | "PARTICIPANT_DENIED";

export const MeetingEventType = {
  CHAT_MESSAGE: "CHAT_MESSAGE" as MeetingEventType,
  PARTICIPANT_WAITING: "PARTICIPANT_WAITING" as MeetingEventType,
  PARTICIPANT_ADMITTED: "PARTICIPANT_ADMITTED" as MeetingEventType,
  PARTICIPANT_DENIED: "PARTICIPANT_DENIED" as MeetingEventType,
};

export type MeetingStatus = "READY" | "SCHEDULED" | "ACTIVE" | "ENDED" | "CANCELED";

export type MeetingType = "INSTANT" | "LATER" | "SCHEDULED";

export type ParticipantRole = "HOST" | "PARTICIPANT" | "INTERPRETER";

export type WaitingRoomStatus = "PENDING" | "ADMITTED" | "DENIED";

export type LiveKitTokenStatus = "WAITING" | "JOINED" | "DENIED";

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

export interface InstantMeetingCreatedResponse {
  meetingId: number;
  meetingCode: string;
  title: string;
  hostName: string;
  type: MeetingType;
  joinUrl: string;
  livekitToken: string;
  livekitUrl: string;
}

export interface MeetingCreatedResponse {
  meetingId: number;
  meetingCode: string;
  title: string;
  hostName: string;
  type: MeetingType;
  scheduledStartTime: string | null;
  joinUrl: string;
}

export interface MeetingParticipantResponse {
  participantId: number;
  participantName: string | null;
  user: UserSummaryResponse;
  role: ParticipantRole;
  joinedAt: string;
  leftAt: string | null;
  livekitIdentity: string | null;
  livekitParticipantSid: string | null;
  disconnectReason: string | null;
  waitingRoomStatus: WaitingRoomStatus;
}

export interface ChatMessageResponse {
  id: number;
  senderId: number;
  senderName: string;
  message: string;
  sentAt: string;
}

export interface LiveKitTokenResponse {
  token: string | null;
  url: string | null;
  status: LiveKitTokenStatus;
  isHost: boolean;
  signLanguageCode?: string | null;
  captionLanguageCode?: string | null;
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
}

export interface CreateLaterMeetingRequest {
  title?: string;
  description?: string;
}

export interface CreateScheduledMeetingRequest {
  title?: string;
  description?: string;
  scheduledStartTime: string;
  scheduledEndTime?: string;
}

// STOMP message types (only chat remains — signaling removed with LiveKit migration)
export interface ChatMessageRequest {
  message: string;
}

export interface AdmitParticipantRequest {
  userId: number;
  admit: boolean;
}

export interface MuteParticipantRequest {
  trackSid: string;
  muted: boolean;
}

export interface RoomMetadataUpdateRequest {
  metadata: string;
}

export interface MeetingEventMessage {
  type: MeetingEventType;
  userId: number;
  username: string;
  data: unknown;
  timestamp: string;
}
