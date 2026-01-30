import { Navigate, Outlet } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { authService } from '../services/auth.service';
import LoadingSpinner from "./LoadingSpinner.tsx";

export default function ProtectedRoute({ redirectTo = '/login' }) {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);

  useEffect(() => {
    const checkAuth = async () => {
      if (!authService.isAuthenticated()) {
        setIsAuthenticated(false);
        return;
      }

      try {
        await authService.getCurrentUser(); // Validates token
        setIsAuthenticated(true);
      } catch (error) {
        authService.logout();
        setIsAuthenticated(false);
        console.log(error);
      }
    };
    checkAuth();
  }, []);

  if (isAuthenticated === null) {
    return <LoadingSpinner />;
  }

  if (!isAuthenticated) {
    return <Navigate to={redirectTo} replace />;
  }

  return <Outlet />;
}