import { apiClient } from './api';
import type { TranslationResponse, PageResponse, HistoryParams } from '../types/translation.types';

export const translationService = {
  translate: async (
    video: File,
    sourceLanguage: string,
    targetLanguage: string,
    videoTitle: string,
    onUploadProgress?: (progressEvent: { loaded: number; total?: number }) => void
  ): Promise<TranslationResponse> => {
    const formData = new FormData();
    formData.append('video', video);
    formData.append('sourceLanguage', sourceLanguage);
    formData.append('targetLanguage', targetLanguage);

    if (videoTitle) formData.append('videoTitle', videoTitle);

    const response = await apiClient.uploadFile<TranslationResponse>(
      '/translations',
      formData,
      onUploadProgress
    );
    return response.data;
  },

  getTranslation: async (id: number): Promise<TranslationResponse> => {
    const response = await apiClient.get<TranslationResponse>(`/translations/${id}`);
    return response.data;
  },

  getHistory: async (params?: HistoryParams): Promise<PageResponse<TranslationResponse>> => {
    const searchParams = new URLSearchParams();
    if (params?.page !== undefined) searchParams.set('page', String(params.page));
    if (params?.size !== undefined) searchParams.set('size', String(params.size));
    if (params?.status) searchParams.set('status', params.status);
    if (params?.sortBy) searchParams.set('sortBy', params.sortBy);
    if (params?.sortDir) searchParams.set('sortDir', params.sortDir);

    const query = searchParams.toString();
    const url = `/translations/history${query ? `?${query}` : ''}`;

    const response = await apiClient.get<PageResponse<TranslationResponse>>(url);
    return response.data;
  },

  retryTranslation: async (id: number): Promise<TranslationResponse> => {
    const response = await apiClient.post<TranslationResponse>(`/translations/${id}/retry`);
    return response.data;
  },

  deleteTranslation: async (id: number): Promise<void> => {
    await apiClient.delete<void>(`/translations/${id}`);
  },
};