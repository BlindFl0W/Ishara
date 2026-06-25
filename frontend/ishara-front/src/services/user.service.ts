import { apiClient } from './api';
import type { User, UserLanguagePreferencesRequest } from '../types/auth.types';
import type { ChangePasswordRequest, UserProfileResponse, UserUpdateRequest } from '../types/user.types';

export const userService = {
  updateLanguagePreferences: async (
    data: UserLanguagePreferencesRequest,
  ): Promise<User> => {
    const response = await apiClient.put<User>('/users/me/languages', data);
    return response.data;
  },

  getUserProfile: async (): Promise<UserProfileResponse> => {
    const response = await apiClient.get<UserProfileResponse>(`/users/me/profile`);
    return response.data;
  },

  updateProfile: async (data: UserUpdateRequest): Promise<User> => {
    const response = await apiClient.put<User>(`/users/me`, data);
    return response.data;
  },

  uploadAvatar: async (file: File): Promise<UserProfileResponse> => {
    const formData = new FormData();
    formData.append('avatar', file);

    const response = await apiClient.uploadFile<UserProfileResponse>(`/users/me/avatar`, formData);
    return response.data;
  },

  changePassword: async (data: ChangePasswordRequest): Promise<void> => {
    await apiClient.patch<void>(`/users/me/password`, data);
  },
};
