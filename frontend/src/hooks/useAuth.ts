import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';

import { authApi } from '@/api/auth';
import type { ChangePasswordIn, LoginIn } from '@/types/auth';

export const AUTH_ME_QUERY_KEY = ['auth', 'me'] as const;

export function useAuthMe() {
  return useQuery({
    queryKey: AUTH_ME_QUERY_KEY,
    queryFn: () => authApi.me(),
    retry: false,
    staleTime: 60_000,
  });
}

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: LoginIn) => {
      await authApi.ensureCsrf();
      return authApi.login(payload);
    },
    onSuccess: async (data) => {
      queryClient.setQueryData(AUTH_ME_QUERY_KEY, data);
      await queryClient.invalidateQueries({ queryKey: AUTH_ME_QUERY_KEY });
      await queryClient.invalidateQueries();
    },
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  return useMutation({
    mutationFn: () => authApi.logout(),
    onSuccess: () => {
      queryClient.clear();
      navigate('/login', { replace: true });
    },
  });
}

export function useChangePassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: ChangePasswordIn) => authApi.changePassword(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: AUTH_ME_QUERY_KEY });
    },
  });
}
