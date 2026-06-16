import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { languageService } from '../services/language.service';
import { MODEL_BACKED_SPOKEN_CODES, type Language } from '../types/language.types';

interface LanguageContextValue {
  signLanguages: Language[];
  captionLanguages: Language[];
  /** Model-backed subset of caption languages selectable as a spoken language. */
  spokenLanguages: Language[];
  isLoading: boolean;
}

const LanguageContext = createContext<LanguageContextValue>({
  signLanguages: [],
  captionLanguages: [],
  spokenLanguages: [],
  isLoading: true,
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [signLanguages, setSignLanguages] = useState<Language[]>([]);
  const [captionLanguages, setCaptionLanguages] = useState<Language[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      languageService.getSignLanguages(),
      languageService.getCaptionLanguages(),
    ])
      .then(([sign, caption]) => {
        setSignLanguages(sign);
        setCaptionLanguages(caption);
      })
      .finally(() => setIsLoading(false));
  }, []); // runs once on mount

  const spokenLanguages = useMemo(
    () => captionLanguages.filter((l) => MODEL_BACKED_SPOKEN_CODES.includes(l.code)),
    [captionLanguages],
  );

  return (
    <LanguageContext.Provider
      value={{ signLanguages, captionLanguages, spokenLanguages, isLoading }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export const useLanguages = () => useContext(LanguageContext);