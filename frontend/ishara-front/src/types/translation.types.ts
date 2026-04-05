export type TranslationStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export interface TranslationResponse {
  translationId: number;
  status: TranslationStatus;
  translatedText: string | null;
  glosses: string[] | null;
  createdAt: string;
  errorMessage: string | null;
}