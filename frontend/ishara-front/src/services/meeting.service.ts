import { apiClient } from './api';
import type {
  CreateInstantMeetingRequest,
  CreateScheduledMeetingRequest,
  MeetingCreatedResponse,
  MeetingDetailResponse,
  MeetingParticipantResponse,
  ChatMessageResponse,
  MeetingResponse,
  IceServerConfig
} from '../types/meeting.types';

export const meetingService = {
  createInstantMeeting: async (request: CreateInstantMeetingRequest): Promise<MeetingCreatedResponse> => {
    const response = await apiClient.post<MeetingCreatedResponse>('/meetings/instant', request);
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

  getIceServers: async (): Promise<IceServerConfig[]> => {
    const response = await apiClient.get<IceServerConfig[]>('/meetings/ice-servers');
    return response.data;
  }
};
