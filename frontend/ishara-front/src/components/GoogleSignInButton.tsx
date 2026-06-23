import { GoogleLogin, type CredentialResponse } from '@react-oauth/google';
import { useNavigate } from 'react-router-dom';
import type { AxiosError } from 'axios';
import { authService } from '../services/auth.service';
import type { ErrorResponse } from '../types/api.types';

interface GoogleSignInButtonProps {
  onError: (message: string) => void;
}

function extractMessage(error: unknown): string {
  const axiosError = error as AxiosError<ErrorResponse>;
  if (axiosError?.response?.data?.message) return axiosError.response.data.message;
  if (error instanceof Error && error.message) return error.message;
  return 'Google sign-in failed. Please try again.';
}

export default function GoogleSignInButton({ onError }: GoogleSignInButtonProps) {
  const navigate = useNavigate();

  const handleSuccess = async (credentialResponse: CredentialResponse) => {
    const idToken = credentialResponse.credential;
    if (!idToken) {
      onError('Google sign-in failed: no credential returned.');
      return;
    }
    try {
      await authService.loginWithGoogle(idToken);
      navigate('/home');
    } catch (error) {
      onError(extractMessage(error));
    }
  };

  return (
    <GoogleLogin
      onSuccess={handleSuccess}
      onError={() => onError('Google sign-in was cancelled or failed.')}
      theme="filled_black"
      shape="pill"
      text="continue_with"
      width="320"
    />
  );
}
