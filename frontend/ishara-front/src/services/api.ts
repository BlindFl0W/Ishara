import axios, { AxiosError, type AxiosInstance, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import type { ApiResponse, ErrorResponse } from '../types/api.types';
import type { AuthResponse } from "../types/auth.types.ts";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

class ApiClient {
  private readonly client: AxiosInstance;
  private accessToken: string | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  private isRefreshing = false;
  private refreshPromise: Promise<string> | null = null;
  private onAuthFailureCallback: (() => void) | null = null;

  constructor() {
    this.client = axios.create({
      baseURL: API_BASE_URL,
      withCredentials: true,
      headers: {
        'Content-Type': 'application/json',
      },
    });

    // Request interceptor to add auth token
    this.client.interceptors.request.use(
      (config) => {
        const token = this.getAccessToken();
        if (token) {
          config.headers.Authorization = `Bearer ${token}`;
        }
        return config;
      },
      (error) => Promise.reject(error)
    );

    // Response interceptor for error handling
    this.client.interceptors.response.use(
      (response) => response,
      async (error: AxiosError<ErrorResponse>) => {
        const originalRequest = error.config as InternalAxiosRequestConfig & { _retry?: boolean };

        const url = originalRequest?.url ?? '';
        if (['/auth/login', '/auth/register', '/auth/oauth/google', '/auth/verify-email', '/auth/resend-verification', '/auth/forgot-password', '/auth/reset-password'].some(p => url.includes(p))) {
          return Promise.reject(error);
        }

        if (error.response?.status === 401) {

          // If this is the refresh endpoint failing, notify auth failure
          if (originalRequest?.url?.includes('/auth/refresh')) {
            this.onAuthFailureCallback?.();
            return Promise.reject(error);
          }

          // If already retried, reject
          if (originalRequest._retry) {
            return Promise.reject(error);
          }

          // If already refreshing, queue this request
          if (this.isRefreshing && this.refreshPromise) {
            return this.refreshPromise
              .then((token) => {
                if (originalRequest.headers) {
                  originalRequest.headers.Authorization = `Bearer ${token}`;
                }
                originalRequest._retry = true; // Mark as retry
                return this.client(originalRequest);
              })
              .catch((err) => {
                return Promise.reject(err);
              });
          }

          originalRequest._retry = true;

          try {
            const token = await this.refreshAccessToken();
            if (originalRequest.headers) {
              originalRequest.headers.Authorization = `Bearer ${token}`;
            }
            return this.client(originalRequest);
          } catch (refreshError) {
            return Promise.reject(refreshError);
          }
        }

        const message = error.response?.data?.message ?? 'An unexpected error occurred';
        return Promise.reject(new Error(message));
      }
    );
  }

  public getAccessToken(): string | null {
    return this.accessToken;
  }

  public onAuthFailure(callback: () => void) {
    this.onAuthFailureCallback = callback;
  }

  public setSession(accessToken: string, expiresIn: number) {
    this.accessToken = accessToken;
    
    // Clear any existing timer
    if (this.refreshTimer) {
      clearTimeout(this.refreshTimer);
    }
    
    // Proactive refresh shortly before expiry (10 seconds before, min 5 seconds)
    const refreshDelayMs = Math.max(5000, (expiresIn * 1000) - 10000);
    this.refreshTimer = setTimeout(() => {
      this.refreshAccessToken().catch(() => {
        // Silent failure in background, subsequent API calls will hit 401 and try again or logout
      });
    }, refreshDelayMs);
  }

  public clearSession() {
    this.accessToken = null;
    if (this.refreshTimer) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  public async refreshAccessToken(): Promise<string> {
    if (this.isRefreshing && this.refreshPromise) {
      return this.refreshPromise;
    }

    this.isRefreshing = true;
    this.refreshPromise = (async () => {
      try {
        const refreshResponse = await axios.post<ApiResponse<AuthResponse>>(
          `${API_BASE_URL}/auth/refresh`,
          {},
          { withCredentials: true }
        );

        const { accessToken, expiresIn } = refreshResponse.data.data;
        if (!accessToken) {
          throw new Error('Refresh response missing access token');
        }

        this.setSession(accessToken, expiresIn);
        return accessToken;
      } catch (error) {
        this.clearSession();
        this.onAuthFailureCallback?.();
        throw error;
      } finally {
        this.isRefreshing = false;
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  public async bootstrap(): Promise<boolean> {
    try {
      await this.refreshAccessToken();
      return true;
    } catch {
      return false; // Silently fail on bootstrap, means unauthenticated
    }
  }

  async get<T>(url: string): Promise<ApiResponse<T>> {
    const response: AxiosResponse<ApiResponse<T>> = await this.client.get(url);
    return response.data;
  }

  async post<T>(url: string, data?: unknown, _p0?: { headers: { 'Content-Type': string; }; }): Promise<ApiResponse<T>> {
    const response: AxiosResponse<ApiResponse<T>> = await this.client.post(url, data);
    return response.data;
  }

  async put<T>(url: string, data?: unknown): Promise<ApiResponse<T>> {
    const response: AxiosResponse<ApiResponse<T>> = await this.client.put(url, data);
    return response.data;
  }

  async delete<T>(url: string): Promise<ApiResponse<T>> {
    const response: AxiosResponse<ApiResponse<T>> = await this.client.delete(url);
    return response.data;
  }

  async patch<T>(url: string, data?: unknown): Promise<ApiResponse<T>> {
    const response: AxiosResponse<ApiResponse<T>> = await this.client.patch(url, data);
    return response.data;
  }

  async uploadFile<T>(url: string, data: FormData): Promise<ApiResponse<T>> {
    const response: AxiosResponse<ApiResponse<T>> = await this.client.post(url, data, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
    return response.data;
  }

  // Direct access to axios instance for special cases
  getClient(): AxiosInstance {
    return this.client;
  }
}

export const apiClient = new ApiClient();