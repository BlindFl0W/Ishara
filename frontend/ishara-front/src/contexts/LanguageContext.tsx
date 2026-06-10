import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { languageService } from '../services/language.service';
import type { Language } from '../types/language.types';

interface LanguageContextValue {
  signLanguages: Language[];
  captionLanguages: Language[];
  isLoading: boolean;
}

const LanguageContext = createContext<LanguageContextValue>({
  signLanguages: [],
  captionLanguages: [],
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

  return (
    <LanguageContext.Provider value={{ signLanguages, captionLanguages, isLoading }}>
      {children}
    </LanguageContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export const useLanguages = () => useContext(LanguageContext);