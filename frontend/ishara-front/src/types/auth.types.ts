import type {Language} from "./language.types.ts";

export interface RegisterRequest {
  name: string;
  email: string;
  password: string;
  preferredSignLanguageCode?: string;
  preferredCaptionLanguageCode: string;
  preferredSpokenLanguageCode: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface GoogleLoginRequest {
  idToken: string;
}

export interface User {
  id: number;
  name: string;
  email: string;
  avatarUrl?: string | null;
  preferredSignLanguage?: Language;
  preferredCaptionLanguage?: Language;
  preferredSpokenLanguage?: Language;
  createdAt: string;
  updatedAt: string;
}

export interface UserLanguagePreferencesRequest {
  signLanguageCode: string | null;
  captionLanguageCode: string | null;
  spokenLanguageCode: string | null;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken?: string;
  tokenType: string;
  expiresIn: number;
  user: User;
}

export interface VerifyEmailRequest {
  email: string;
  code: string;
}

export interface RegistrationResponse {
  email: string;
  verificationRequired: boolean;
  resendInSeconds: number;
}

export interface ResendVerificationResponse {
  resendInSeconds: number;
}

export interface ForgotPasswordResponse {
  resendInSeconds: number;
}

export interface ResetPasswordRequest {
  email: string;
  code: string;
  newPassword: string;
}
