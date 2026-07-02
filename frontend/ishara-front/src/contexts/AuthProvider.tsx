import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { apiClient } from '../services/api';
import { authService } from '../services/auth.service';
import type { User } from '../types/auth.types';

type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

interface AuthContextType {
  status: AuthStatus;
  user: User | null;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<User | null>(null);

  const fetchUser = async () => {
    try {
      const userData = await authService.getCurrentUser();
      setUser(userData);
      setStatus('authenticated');
    } catch {
      setUser(null);
      setStatus('unauthenticated');
    }
  };

  useEffect(() => {
    apiClient.onAuthFailure(() => {
      setUser(null);
      setStatus('unauthenticated');
    });

    const initAuth = async () => {
      setStatus('loading');
      const hasSession = await apiClient.bootstrap();
      if (hasSession) {
        await fetchUser();
      } else {
        setStatus('unauthenticated');
      }
    };
    
    initAuth();
  }, []);

  return (
    <AuthContext.Provider value={{ status, user, refreshUser: fetchUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
