import { createContext, useContext, useState, type ReactNode } from 'react';
import type { TranslationResponse } from '../types/translation.types';

interface TranslationContextValue {
  file: File | null;
  setFile: (file: File | null) => void;
  result: TranslationResponse | null;
  setResult: (result: TranslationResponse | null) => void;
  error: string | null;
  setError: (error: string | null) => void;
  isLoading: boolean;
  setIsLoading: (loading: boolean) => void;
  uploadProgress: number;
  setUploadProgress: (progress: number) => void;
  pollingId: number | null;
  setPollingId: (id: number | null) => void;
  reset: () => void;
}

const TranslationContext = createContext<TranslationContextValue | null>(null);

export function TranslationProvider({ children }: { children: ReactNode }) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<TranslationResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [pollingId, setPollingId] = useState<number | null>(null);

  const reset = () => {
    setFile(null);
    setResult(null);
    setError(null);
    setIsLoading(false);
    setUploadProgress(0);
    setPollingId(null);
  };

  return (
    <TranslationContext.Provider value={{
      file, setFile,
      result, setResult,
      error, setError,
      isLoading, setIsLoading,
      uploadProgress, setUploadProgress,
      pollingId, setPollingId,
      reset,
    }}>
      {children}
    </TranslationContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export const useTranslation = () => {
  const context = useContext(TranslationContext);
  if (!context) throw new Error('useTranslation must be used within TranslationProvider');
  return context;
};