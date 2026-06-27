import { apiClient } from './api';

interface GoogleCalendarStatus {
  connected: boolean;
}

export const googleCalendarService = {
  /** Returns whether the current user has a stored Google Calendar refresh token. */
  getStatus: async (): Promise<boolean> => {
    const res = await apiClient.get<GoogleCalendarStatus>('/integrations/google-calendar/status');
    return res.data.connected;
  },

  /**
   * Exchange a one-time OAuth auth code (from the useGoogleLogin popup) for a refresh token
   * and persist it server-side for the current user.
   */
  connect: async (code: string): Promise<void> => {
    await apiClient.post<GoogleCalendarStatus>('/integrations/google-calendar/connect', { code });
  },

  /** Remove the current user's stored Google Calendar credential. */
  disconnect: async (): Promise<void> => {
    await apiClient.delete<void>('/integrations/google-calendar');
  },
};
