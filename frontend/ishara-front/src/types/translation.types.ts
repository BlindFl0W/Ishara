export type TranslationStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export interface TranslationResponse {
  translationId: number;
  status: TranslationStatus;
  translatedText: string | null;
  glosses: string[] | null;
  sourceLanguageName: string;
  targetLanguageName: string;
  videoTitle: string;
  createdAt: string;
  errorMessage: string | null;
}