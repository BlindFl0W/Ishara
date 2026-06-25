import {
  createContext, useContext, useEffect, useState, type ReactNode,
} from 'react';
import type { UploadEntry } from '../types/translation.types';

// Persist the ids of in-flight (committed, still-tracking) translations so a reload can rejoin
// their live status. File objects cannot be persisted, so ready/pending/uploading entries are
// lost on reload — the same as an un-submitted file was before this change.
const TRACKED_IDS_KEY = 'trackedTranslationIds';

function loadRestoredEntries(): UploadEntry[] {
  const stored = sessionStorage.getItem(TRACKED_IDS_KEY);
  if (!stored) return [];
  try {
    const ids: number[] = JSON.parse(stored);
    return ids.map(id => ({
      localId: `restored-${id}`,
      file: null,
      title: `Translation #${id}`,
      translationId: id,
      phase: 'tracking' as const,
      uploadProgress: 100,
      error: null,
      sourceLanguageCode: null,
      targetLanguageCode: null,
      localStatus: null,
    }));
  } catch {
    return [];
  }
}

interface TranslationContextValue {
  /** The full upload queue. */
  entries: UploadEntry[];
  setEntries: React.Dispatch<React.SetStateAction<UploadEntry[]>>;
  /** The entry whose live detail the main container shows; `null` falls back to a default. */
  focusedId: string | null;
  setFocusedId: (id: string | null) => void;
  /** Clear the whole queue and the persisted tracked ids. */
  reset: () => void;
}

const TranslationContext = createContext<TranslationContextValue | null>(null);

export function TranslationProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<UploadEntry[]>(loadRestoredEntries);
  const [focusedId, setFocusedId] = useState<string | null>(null);

  // Keep the persisted tracked-id list in sync with the live queue so a reload resumes them.
  useEffect(() => {
    const ids = entries
      .filter(e => e.phase === 'tracking' && e.translationId != null)
      .map(e => e.translationId as number);
    if (ids.length) sessionStorage.setItem(TRACKED_IDS_KEY, JSON.stringify(ids));
    else sessionStorage.removeItem(TRACKED_IDS_KEY);
  }, [entries]);

  const reset = () => {
    setEntries([]);
    setFocusedId(null);
    sessionStorage.removeItem(TRACKED_IDS_KEY);
  };

  return (
    <TranslationContext.Provider value={{ entries, setEntries, focusedId, setFocusedId, reset }}>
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
