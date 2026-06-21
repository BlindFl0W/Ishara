export type TranslationStatus = 'PENDING' | 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';

/** Worker processing stages, in order, reported while PROCESSING. */
export type TranslationStage = 'EXTRACTING' | 'RECOGNIZING' | 'TRANSLATING';

/** Non-terminal statuses — the translation is still in flight. */
export const IN_PROGRESS_STATUSES: TranslationStatus[] = ['PENDING', 'QUEUED', 'PROCESSING'];

export interface InitUploadRequest {
  filename: string;
  sizeBytes: number;
  contentType: string;
  sourceLanguageCode: string;
  targetLanguageCode: string;
  videoTitle?: string;
}

export interface InitUploadResponse {
  translationId: number;
  uploadUrl: string;
  objectKey: string;
}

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
  stage: string | null;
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