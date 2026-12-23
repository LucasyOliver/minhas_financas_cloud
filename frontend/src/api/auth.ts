import { apiRequest, getCsrfToken } from '@/api/client';
import type {
  AuthMeOut,
  ChangePasswordIn,
  ChangePasswordOut,
  CsrfTokenOut,
  LoginIn,
} from '@/types/auth';

export const authApi = {
  getCsrf: () => apiRequest<CsrfTokenOut>('/auth/csrf'),

  ensureCsrf: async (): Promise<string> => {
    const existing = getCsrfToken();
    if (existing) {
      return existing;
    }
    const { csrf_token } = await apiRequest<CsrfTokenOut>('/auth/csrf');
    return csrf_token;
  },

  me: () => apiRequest<AuthMeOut>('/auth/me'),

  login: async (payload: LoginIn): Promise<AuthMeOut> => {
    const csrfToken = await authApi.ensureCsrf();
    return apiRequest<AuthMeOut>('/auth/login', {
      method: 'POST',
      body: payload,
      headers: csrfToken ? { 'X-CSRFToken': csrfToken } : undefined,
    });
  },

  logout: async (): Promise<void> => {
    const csrfToken = await authApi.ensureCsrf();
    await apiRequest<void>('/auth/logout', {
      method: 'POST',
      headers: csrfToken ? { 'X-CSRFToken': csrfToken } : undefined,
    });
  },

  changePassword: async (payload: ChangePasswordIn): Promise<ChangePasswordOut> => {
    const csrfToken = await authApi.ensureCsrf();
    return apiRequest<ChangePasswordOut>('/auth/change-password', {
      method: 'POST',
      body: payload,
      headers: csrfToken ? { 'X-CSRFToken': csrfToken } : undefined,
    });
  },
};
