import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { languageService } from '../services/language.service';
import { type Language } from '../types/language.types';

interface LanguageContextValue {
  signLanguages: Language[];
  captionLanguages: Language[];
  spokenLanguages: Language[];
  translationLanguages: Language[];
  isLoading: boolean;
  error: Error | null;
}

const LanguageContext = createContext<LanguageContextValue>({
  signLanguages: [],
  captionLanguages: [],
  spokenLanguages: [],
  translationLanguages: [],
  isLoading: true,
  error: null,
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [signLanguages, setSignLanguages] = useState<Language[]>([]);
  const [captionLanguages, setCaptionLanguages] = useState<Language[]>([]);
  const [spokenLanguages, setSpokenLanguages] = useState<Language[]>([]);
  const [translationLanguages, setTranslationLanguages] = useState<Language[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    languageService.getAllLanguages()
      .then((langs) => {
        if (controller.signal.aborted) return;

        const captionSpokenLanguages = langs.filter((lang) => lang.type === 'CAPTION_SPOKEN');
        const signLanguages = langs.filter((lang) => lang.type === 'SIGN');
        const translationLanguages = langs.filter((lang) => lang.type === 'TRANSLATION');

        setSignLanguages(signLanguages);
        setCaptionLanguages(captionSpokenLanguages);
        setSpokenLanguages(captionSpokenLanguages);
        setTranslationLanguages(translationLanguages);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
  }, []);

  return (
    <LanguageContext.Provider
      value={{ signLanguages, captionLanguages, spokenLanguages, translationLanguages, isLoading, error }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export const useLanguages = () => useContext(LanguageContext);