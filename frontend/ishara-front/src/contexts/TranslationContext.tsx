import { createContext, useContext, useState, type ReactNode } from 'react';
import type { TranslationResponse } from '../types/translation.types';

const ACTIVE_ID_KEY = 'activeTranslationId';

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
  /** The translation this upload session is tracking; persisted so a reload can rejoin its status. */
  activeTranslationId: number | null;
  setActiveTranslationId: (id: number | null) => void;
  reset: () => void;
}

const TranslationContext = createContext<TranslationContextValue | null>(null);

export function TranslationProvider({ children }: { children: ReactNode }) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<TranslationResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  // Restore an in-flight translation id across reloads so the user rejoins its live status.
  const [activeTranslationId, setActiveTranslationIdState] = useState<number | null>(() => {
    const stored = sessionStorage.getItem(ACTIVE_ID_KEY);
    return stored ? Number(stored) : null;
  });

  const setActiveTranslationId = (id: number | null) => {
    setActiveTranslationIdState(id);
    if (id == null) sessionStorage.removeItem(ACTIVE_ID_KEY);
    else sessionStorage.setItem(ACTIVE_ID_KEY, String(id));
  };

  const reset = () => {
    setFile(null);
    setResult(null);
    setError(null);
    setIsLoading(false);
    setUploadProgress(0);
    setActiveTranslationId(null);
  };

  return (
    <TranslationContext.Provider value={{
      file, setFile,
      result, setResult,
      error, setError,
      isLoading, setIsLoading,
      uploadProgress, setUploadProgress,
      activeTranslationId, setActiveTranslationId,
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
