import { apiClient } from './api';
import type { LiveKitTokenResponse } from '../types/meeting.types';

/**
 * Service for LiveKit-related API calls.
 * Currently only fetches access tokens from our backend.
 */
export const livekitService = {
  /**
   * Fetch a LiveKit access token for the given meeting.
   * The backend validates meeting access and waiting-room state.
   * When status is WAITING, no token/url is issued yet.
   */
  getToken: async (meetingCode: string, participantName?: string): Promise<LiveKitTokenResponse> => {
    let url = `/livekit/token?meetingCode=${encodeURIComponent(meetingCode)}`;
    if (participantName && participantName.trim() !== '') {
      url += `&participantName=${encodeURIComponent(participantName.trim())}`;
    }
    const response = await apiClient.get<LiveKitTokenResponse>(url);
    return response.data;
  }
};
