import { ThemeProvider } from './ThemeContext';
import { LanguageProvider } from './LanguageContext';
import { TranslationProvider } from './TranslationContext';
import { AuthProvider } from './AuthProvider';
import type {ReactNode} from "react";

export function AppProvider({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <LanguageProvider>
        <TranslationProvider>
          <AuthProvider>
            {children}
          </AuthProvider>
        </TranslationProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}