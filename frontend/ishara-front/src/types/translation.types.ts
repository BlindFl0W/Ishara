export type TranslationStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export interface TranslationResponse {
  translationId: number;
  status: TranslationStatus;
  translatedText: string | null;
  glosses: string[] | null;
  sourceLanguageName: string;
  sourceLanguageCode: string;
  targetLanguageName: string;
  targetLanguageCode: string;
  videoTitle: string;
  createdAt: string;
  errorMessage: string | null;
  processingTimeMs: number | null;
}

export interface PageResponse<T> {
  content: T[];
  pageNumber: number;
  pageSize: number;
  totalElements: number;
  totalPages: number;
  first: boolean;
  last: boolean;
  empty: boolean;
}

export interface HistoryParams {
  page?: number;
  size?: number;
  status?: TranslationStatus;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
}