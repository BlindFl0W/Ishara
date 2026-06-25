import { apiClient } from './api';
import type {Language} from '../types/language.types';

export const languageService = {
  getAllLanguages: async (): Promise<Language[]> => {
    const response = await apiClient.get<Language[]>('/languages');
    return response.data;
  },

  getSignLanguages: async (): Promise<Language[]> => {
    const response = await apiClient.get<Language[]>('/languages/sign');
    return response.data;
  },

  getCaptionLanguages: async (): Promise<Language[]> => {
    const response = await apiClient.get<Language[]>('/languages/caption');
    return response.data;
  },

  getTranslationLanguages: async (): Promise<Language[]> => {
    const response = await apiClient.get<Language[]>('/languages/translation');
    return response.data;
  },

  getLanguage: async (code: string): Promise<Language> => {
    const response = await apiClient.get<Language>(`/languages/${code}`);
    return response.data;
  },
};