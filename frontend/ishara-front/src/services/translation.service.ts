import axios from 'axios';
import { apiClient } from './api';
import type {
  TranslationResponse, PageResponse, HistoryParams,
  InitUploadRequest, InitUploadResponse,
} from '../types/translation.types';

export const translationService = {
  /**
   * Step 1: reserve a translation and get a presigned URL for a direct-to-MinIO upload.
   */
  initUpload: async (request: InitUploadRequest): Promise<InitUploadResponse> => {
    const response = await apiClient.post<InitUploadResponse>('/translations/init', request);
    return response.data;
  },

  /**
   * Step 2: PUT the video bytes straight to MinIO using the presigned URL. This bypasses the
   * backend entirely — a plain axios call with no auth header and no apiClient interceptors.
   * The resolved {@code contentType} is sent as the PUT Content-Type header so the stored
   * object gets the correct MIME type (fixes AVI/MOV commit failures).
   */
  uploadToPresigned: async (
    uploadUrl: string,
    video: File,
    contentType: string,
    onUploadProgress?: (progressEvent: { loaded: number; total?: number }) => void
  ): Promise<void> => {
    await axios.put(uploadUrl, video, {
      headers: { 'Content-Type': contentType },
      onUploadProgress,
    });
  },

  /**
   * Step 3: confirm the upload completed so the backend verifies the object and enqueues the job.
   */
  commitUpload: async (id: number): Promise<TranslationResponse> => {
    const response = await apiClient.post<TranslationResponse>(`/translations/${id}/commit`);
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

  cancelTranslation: async (id: number): Promise<TranslationResponse> => {
    const response = await apiClient.post<TranslationResponse>(`/translations/${id}/cancel`);
    return response.data;
  },

  deleteTranslation: async (id: number): Promise<void> => {
    await apiClient.delete<void>(`/translations/${id}`);
  },

  synthesizeSpeech: async (text: string, languageCode: string): Promise<string> => {
    const response = await apiClient.post<string>('/translations/tts', { text, languageCode });
    return response.data;
  },
};