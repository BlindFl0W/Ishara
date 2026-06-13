export interface UserProfileResponse {
  id: number;
  name: string;
  email: string;
  bio?: string;
  role?: string;
  organization?: string;
  avatarUrl?: string;
}

export interface UserUpdateRequest {
  name?: string;
  bio?: string;
  role?: string;
  organization?: string;
}

export interface UserSummaryResponse {
  id: number;
  name: string;
  email: string;
  avatarUrl: string | null;
}
