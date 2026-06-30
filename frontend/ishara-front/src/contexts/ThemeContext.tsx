import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type Theme = 'light' | 'dark';
export type ThemePreference = Theme | 'system';

const STORAGE_KEY = 'theme';

interface ThemeContextValue {
  /** The resolved theme currently applied to the document. */
  theme: Theme;
  /** The user's stored preference ('system' follows the OS). */
  preference: ThemePreference;
  /** Set an explicit preference; 'system' clears the manual choice. */
  setPreference: (preference: ThemePreference) => void;
  /** Flip between light and dark (sets an explicit preference). */
  toggleTheme: () => void;
}

function systemTheme(): Theme {
  return typeof window !== 'undefined'
    && window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

function readStoredPreference(): ThemePreference {
  if (typeof window === 'undefined') return 'system';
  const stored = window.localStorage.getItem(STORAGE_KEY);
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'dark',
  preference: 'system',
  setPreference: () => {},
  toggleTheme: () => {},
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState<ThemePreference>(readStoredPreference);
  const [osTheme, setOsTheme] = useState<Theme>(systemTheme);

  // Resolved theme is derived during render — no setState-in-effect.
  const theme: Theme = preference === 'system' ? osTheme : preference;

  // Track the OS preference so 'system' stays in sync.
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => setOsTheme(media.matches ? 'dark' : 'light');
    media.addEventListener('change', handler);
    return () => media.removeEventListener('change', handler);
  }, []);

  // Apply the resolved theme to <html> and persist the preference.
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    if (preference === 'system') {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, preference);
    }
  }, [theme, preference]);

  const toggleTheme = () => setPreference(theme === 'dark' ? 'light' : 'dark');

  return (
    <ThemeContext.Provider value={{ theme, preference, setPreference, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export const useTheme = () => useContext(ThemeContext);
