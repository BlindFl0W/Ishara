import { ThemeProvider } from './ThemeContext';
import { LanguageProvider } from './LanguageContext';
import { TranslationProvider } from './TranslationContext';
import type {ReactNode} from "react";

export function AppProvider({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <LanguageProvider>
        <TranslationProvider>
          {children}
        </TranslationProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}