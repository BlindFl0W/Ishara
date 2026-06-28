import { apiClient } from './api';
import type {
  CreateInstantMeetingRequest,
  CreateLaterMeetingRequest,
  CreateScheduledMeetingRequest,
  InstantMeetingCreatedResponse,
  MeetingCreatedResponse,
  MeetingDetailResponse,
  MeetingParticipantResponse,
  ChatMessageResponse,
  MeetingResponse,
  KnockMeetingResponse,
  ResolveKnockRequest,
  MuteParticipantRequest,
  RoomMetadataUpdateRequest,
  AccessTypeUpdateRequest,
  MeetingAccessType,
  SummaryResponse,
  SummaryEnableRequest,
  SummaryLanguage,
} from '../types/meeting.types';

export const meetingService = {
  createInstantMeeting: async (request: CreateInstantMeetingRequest): Promise<InstantMeetingCreatedResponse> => {
    const response = await apiClient.post<InstantMeetingCreatedResponse>('/meetings/instant', request);
    return response.data;
  },

  createLaterMeeting: async (request: CreateLaterMeetingRequest): Promise<MeetingCreatedResponse> => {
    const response = await apiClient.post<MeetingCreatedResponse>('/meetings/later', request);
    return response.data;
  },

  createScheduledMeeting: async (request: CreateScheduledMeetingRequest): Promise<MeetingCreatedResponse> => {
    const response = await apiClient.post<MeetingCreatedResponse>('/meetings/scheduled', request);
    return response.data;
  },

  startMeeting: async (code: string): Promise<KnockMeetingResponse> => {
    const response = await apiClient.post<KnockMeetingResponse>(`/meetings/${code}/start`);
    return response.data;
  },

  endMeeting: async (code: string): Promise<void> => {
    await apiClient.post<void>(`/meetings/${code}/end`);
  },

  cancelMeeting: async (code: string): Promise<void> => {
    await apiClient.post<void>(`/meetings/${code}/cancel`);
  },

  getMeetingDetail: async (code: string): Promise<MeetingDetailResponse> => {
    const response = await apiClient.get<MeetingDetailResponse>(`/meetings/${code}`);
    return response.data;
  },

  getParticipants: async (code: string): Promise<MeetingParticipantResponse[]> => {
    const response = await apiClient.get<MeetingParticipantResponse[]>(`/meetings/${code}/participants`);
    return response.data;
  },

  getChatHistory: async (code: string): Promise<ChatMessageResponse[]> => {
    const response = await apiClient.get<ChatMessageResponse[]>(`/meetings/${code}/chat`);
    return response.data;
  },

  getMyMeetings: async (): Promise<MeetingResponse[]> => {
    const response = await apiClient.get<MeetingResponse[]>('/meetings/my');
    return response.data;
  },

  // ── Join handshake ──────────────────────────────────────────────────────────

  /**
   * Knock to join a meeting. The single entry point for participants: the backend
   * validates state, deny cooldown, host-join-first and the waiting-room gate, then
   * returns a status. On WAITING the token arrives later over the WebSocket (inside a
   * PARTICIPANT_ADMITTED event), so there is no second HTTP request.
   */
  knock: async (code: string): Promise<KnockMeetingResponse> => {
    const response = await apiClient.post<KnockMeetingResponse>(`/meetings/${code}/knock`);
    return response.data;
  },

  /** Cancel a pending knock (Leave from the waiting screen). Idempotent. */
  cancelKnock: async (code: string): Promise<void> => {
    await apiClient.delete<void>(`/meetings/${code}/knock`);
  },

  /** Host admits (admit=true) or denies (admit=false) a waiting participant. */
  resolveKnock: async (code: string, userId: number, admit: boolean): Promise<void> => {
    const request: ResolveKnockRequest = { admit };
    await apiClient.post<void>(`/meetings/${code}/participants/${userId}/resolve-knock`, request);
  },

  /** Host resolves the whole waiting room in one call — admit all or deny all. */
  resolveAllKnocks: async (code: string, admit: boolean): Promise<void> => {
    const request: ResolveKnockRequest = { admit };
    await apiClient.post<void>(`/meetings/${code}/participants/resolve-all`, request);
  },

  /** Host switches the meeting access policy. Switching to OPEN auto-admits everyone waiting. */
  setAccessType: async (code: string, accessType: MeetingAccessType): Promise<void> => {
    const request: AccessTypeUpdateRequest = { accessType };
    await apiClient.put<void>(`/meetings/${code}/access-type`, request);
  },

  kickParticipant: async (code: string, userId: number): Promise<void> => {
    await apiClient.delete<void>(`/meetings/${code}/participants/${userId}/kick`);
  },

  muteParticipant: async (
    code: string,
    userId: number,
    trackSid: string,
    muted: boolean
  ): Promise<void> => {
    const request: MuteParticipantRequest = { trackSid, muted };
    await apiClient.post<void>(`/meetings/${code}/participants/${userId}/mute`, request);
  },

  updateRoomMetadata: async (code: string, metadata: string): Promise<void> => {
    const request: RoomMetadataUpdateRequest = { metadata };
    await apiClient.put<void>(`/meetings/${code}/metadata`, request);
  },

  // ── Summary ─────────────────────────────────────────────────────────────────

  /** Host enables AI summarization (picks the output language). */
  enableSummary: async (code: string, language: SummaryLanguage): Promise<void> => {
    const request: SummaryEnableRequest = { language };
    await apiClient.put<void>(`/meetings/${code}/summary/enable`, request);
  },

  /** Host disables summarization mid-meeting. */
  disableSummary: async (code: string): Promise<void> => {
    await apiClient.put<void>(`/meetings/${code}/summary/disable`);
  },

  /** Fetch a meeting's summary (status while pending, text when ready). Attendees only. */
  getSummary: async (code: string): Promise<SummaryResponse> => {
    const response = await apiClient.get<SummaryResponse>(`/meetings/${code}/summary`);
    return response.data;
  },
};
