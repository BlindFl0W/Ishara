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
  AdmitParticipantRequest,
  MuteParticipantRequest,
  RoomMetadataUpdateRequest,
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

  startMeeting: async (code: string): Promise<void> => {
    await apiClient.post<void>(`/meetings/${code}/start`);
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

  admitParticipant: async (code: string, userId: number, admit: boolean): Promise<void> => {
    const request: AdmitParticipantRequest = { userId, admit };
    await apiClient.post<void>(`/meetings/${code}/participants/${userId}/admit`, request);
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

  setSpotlight: async (code: string, identity: string): Promise<void> => {
    await apiClient.put<void>(`/meetings/${code}/spotlight/${identity}`);
  },

  clearSpotlight: async (code: string): Promise<void> => {
    await apiClient.delete<void>(`/meetings/${code}/spotlight`);
  },

  updateRoomMetadata: async (code: string, metadata: string): Promise<void> => {
    const request: RoomMetadataUpdateRequest = { metadata };
    await apiClient.put<void>(`/meetings/${code}/metadata`, request);
  },
};
