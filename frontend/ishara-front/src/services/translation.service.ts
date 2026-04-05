import { apiClient } from './api';
import type { TranslationResponse } from '../types/translation.types';

export const translationService = {
  translate: async (
    video: File,
    sourceLanguage: string,
    targetLanguage: string
  ): Promise<TranslationResponse> => {
    const formData = new FormData();
    formData.append('video', video);
    formData.append('sourceLanguage', sourceLanguage);
    formData.append('targetLanguage', targetLanguage);

    const response = await apiClient.uploadFile<TranslationResponse>('/translations', formData);
    return response.data;
  },

  getHistory: async (): Promise<TranslationResponse[]> => {
    const response = await apiClient.get<TranslationResponse[]>('/translations/history');
    return response.data;
  },
};