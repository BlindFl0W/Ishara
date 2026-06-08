import { apiClient } from './api';
import type { User, UserLanguagePreferencesRequest } from '../types/auth.types';

export const userService = {
  updateLanguagePreferences: async (
    data: UserLanguagePreferencesRequest,
  ): Promise<User> => {
    const response = await apiClient.put<User>('/users/me/languages', data);
    return response.data;
  },
};
