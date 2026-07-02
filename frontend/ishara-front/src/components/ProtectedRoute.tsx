import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../contexts/AuthProvider';
import LoadingSpinner from "./LoadingSpinner.tsx";

export default function ProtectedRoute({ redirectTo = '/login' }) {
  const { status } = useAuth();

  if (status === 'loading') {
    return <LoadingSpinner />;
  }

  if (status === 'unauthenticated') {
    return <Navigate to={redirectTo} replace />;
  }

  return <Outlet />;
}