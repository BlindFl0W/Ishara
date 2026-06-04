import { apiClient } from './api';

export interface LiveKitTokenResponse {
  token: string;
  url: string;
}

/**
 * Service for LiveKit-related API calls.
 * Currently only fetches access tokens from our backend.
 */
export const livekitService = {
  /**
   * Fetch a LiveKit access token for the given meeting.
   * The backend validates that the meeting exists and is ACTIVE,
   * then returns a signed JWT + the LiveKit WebSocket URL.
   */
  getToken: async (meetingCode: string): Promise<LiveKitTokenResponse> => {
    const response = await apiClient.get<LiveKitTokenResponse>(
      `/livekit/token?meetingCode=${meetingCode}`
    );
    return response.data;
  }
};
