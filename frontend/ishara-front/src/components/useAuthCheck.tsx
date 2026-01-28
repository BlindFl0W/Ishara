import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { authService } from '../services/auth.service.ts';

export const useAuthCheck = (intervalMs = 60000) => {  // Check every 1 min
  const navigate = useNavigate();

  useEffect(() => {
    const checkAuth = async () => {
      const isAuth = await authService.isAuthenticated();
      if (!isAuth) {
        authService.logout();
      }
    };

    checkAuth();  // Initial check
    const interval = setInterval(checkAuth, intervalMs);

    return () => clearInterval(interval);
  }, [intervalMs, navigate]);
};