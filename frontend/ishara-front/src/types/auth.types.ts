import type {Language} from "./language.types.ts";

export interface RegisterRequest {
  name: string;
  email: string;
  password: string;
  preferredSignLanguageCode?: string;
  preferredCaptionLanguageCode?: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface User {
  id: number;
  name: string;
  email: string;
  preferredSignLanguage?: Language;
  preferredCaptionLanguage?: Language;
  createdAt: string;
  updatedAt: string;
}

export interface UserLanguagePreferencesRequest {
  signLanguageCode: string | null;
  captionLanguageCode: string | null;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresIn: number;
  user: User;
}
