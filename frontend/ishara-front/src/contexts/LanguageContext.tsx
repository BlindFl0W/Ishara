import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { languageService } from '../services/language.service';
import type { Language } from '../types/language.types';

interface LanguageContextValue {
  signLanguages: Language[];
  spokenLanguages: Language[];
  isLoading: boolean;
}

const LanguageContext = createContext<LanguageContextValue>({
  signLanguages: [],
  spokenLanguages: [],
  isLoading: true,
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [signLanguages, setSignLanguages] = useState<Language[]>([]);
  const [spokenLanguages, setSpokenLanguages] = useState<Language[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      languageService.getSignLanguages(),
      languageService.getSpokenLanguages(),
    ])
      .then(([sign, spoken]) => {
        setSignLanguages(sign);
        setSpokenLanguages(spoken);
      })
      .finally(() => setIsLoading(false));
  }, []); // runs once on mount

  return (
    <LanguageContext.Provider value={{ signLanguages, spokenLanguages, isLoading }}>
      {children}
    </LanguageContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export const useLanguages = () => useContext(LanguageContext);