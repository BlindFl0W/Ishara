import type { UserSummaryResponse } from "./user.types.ts";

export type MeetingEventType =
  | "CHAT_MESSAGE"
  | "PARTICIPANT_WAITING"
  | "PARTICIPANT_ADMITTED"
  | "PARTICIPANT_DENIED"
  | "MEETING_ENDED"
  | "MEETING_STARTED"
  | "KNOCK_CANCELED";

export const MeetingEventType = {
  CHAT_MESSAGE: "CHAT_MESSAGE" as MeetingEventType,
  PARTICIPANT_WAITING: "PARTICIPANT_WAITING" as MeetingEventType,
  PARTICIPANT_ADMITTED: "PARTICIPANT_ADMITTED" as MeetingEventType,
  PARTICIPANT_DENIED: "PARTICIPANT_DENIED" as MeetingEventType,
  MEETING_ENDED: "MEETING_ENDED" as MeetingEventType,
  MEETING_STARTED: "MEETING_STARTED" as MeetingEventType,
  KNOCK_CANCELED: "KNOCK_CANCELED" as MeetingEventType,
};

export type MeetingStatus = "READY" | "SCHEDULED" | "ACTIVE" | "ENDED" | "CANCELED";

export type MeetingType = "INSTANT" | "LATER" | "SCHEDULED";

export type ParticipantRole = "HOST" | "PARTICIPANT" | "INTERPRETER";

export type WaitingRoomStatus = "PENDING" | "ADMITTED" | "DENIED";

export type KnockStatus = "JOINED" | "WAITING" | "WAITING_FOR_HOST" | "ENDED" | "BLOCKED";

export type MeetingAccessType = "OPEN" | "ADMIT_FIRST";

// REST Response types
export interface InstantMeetingCreatedResponse {
  meetingId: number;
  meetingCode: string;
  title: string;
  hostName: string;
  type: MeetingType;
  joinUrl: string;
  livekitToken: string;
  livekitUrl: string;
  signLanguageCode?: string | null;
  captionLanguageCode?: string | null;
}

export interface MeetingCreatedResponse {
  meetingId: number;
  meetingCode: string;
  title: string;
  hostName: string;
  type: MeetingType;
  scheduledStartTime: string | null;
  joinUrl: string;
  /** Google Calendar event id when calendar sync was requested. */
  googleEventId?: string | null;
}

export interface MeetingParticipantResponse {
  participantId: number;
  user: UserSummaryResponse;
  role: ParticipantRole;
  joinedAt: string;
  leftAt: string | null;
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

/** A participant who currently has their hand raised (UI view model). */
export interface RaisedHand {
  identity: string;
  name: string;
  avatarUrl: string | null;
}

export interface KnockMeetingResponse {
  token: string | null;
  url: string | null;
  status: KnockStatus;
  isHost: boolean;
  signLanguageCode?: string | null;
  captionLanguageCode?: string | null;
  spokenLanguageCode?: string | null;
  /** Seconds the user must wait before knocking again — only set when status is "BLOCKED". */
  retryAfterSeconds?: number | null;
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
  /** Waiting-room access policy — drives the green-room "Join" vs "Ask to join" CTA. */
  accessType?: MeetingAccessType;
  createdAt: string;
  participants: MeetingParticipantResponse[];
  recordings: unknown[];
  summaries: unknown[];
  chatMessages: ChatMessageResponse[];
  /** True when the current user can re-enter without knocking — drives the green-room "Rejoin" CTA. */
  currentUserAdmitted?: boolean;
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
  /** True when the current user has an active session — drives the dashboard "Rejoin" CTA. */
  joined?: boolean;
  /** Google Calendar event id when calendar sync was used. */
  googleEventId?: string | null;
  /** Google Calendar event link — surfaced on the scheduled card. */
  googleEventLink?: string | null;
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
  scheduledStartTime: string;   // ISO 8601 (with offset/Z)
  scheduledEndTime?: string;    // ISO 8601
  /** When true and the host has connected Google Calendar, create a Calendar event. */
  addToGoogleCalendar?: boolean;
  /** Attendee emails to invite on the Google Calendar event. */
  attendeeEmails?: string[];
}

// STOMP message types (only chat remains — signaling removed with LiveKit migration)
export interface ChatMessageRequest {
  message: string;
}

export interface ResolveKnockRequest {
  admit: boolean;
}

export interface MuteParticipantRequest {
  trackSid: string;
  muted: boolean;
}

export interface RoomMetadataUpdateRequest {
  metadata: string;
}

export interface AccessTypeUpdateRequest {
  accessType: MeetingAccessType;
}

// ── Meeting summary ───────────────────────────────────────────────────────────

export type SummaryStatus = "QUEUED" | "PROCESSING" | "COMPLETED" | "FAILED";

export type SummaryLanguage = "AR" | "EN";

export interface SummaryResponse {
  id: number;
  meetingId: number;
  status: SummaryStatus;
  language: SummaryLanguage | null;
  summaryText: string | null;
  aiModelUsed: string | null;
  errorMessage: string | null;
  generatedAt: string;
}

export interface SummaryEnableRequest {
  language: SummaryLanguage;
}

export interface MeetingEventMessage {
  type: MeetingEventType;
  userId: number;
  username: string;
  data: unknown;
  timestamp: string;
}
