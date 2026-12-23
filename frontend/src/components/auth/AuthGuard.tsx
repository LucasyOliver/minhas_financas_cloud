import * as React from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { AUTH_ME_QUERY_KEY, useAuthMe } from '@/hooks/useAuth';
import type { AuthMeOut } from '@/types/auth';
import { ApiError } from '@/types/common';

interface AuthGuardProps {
  children: React.ReactNode;
}

export function AuthGuard({ children }: AuthGuardProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: authMe, isLoading, isError, error, refetch } = useAuthMe();

  const currentFrom = `${location.pathname}${location.search}${location.hash}`;

  React.useEffect(() => {
    const handleUnauthorized = () => {
      queryClient.setQueryData<AuthMeOut>(AUTH_ME_QUERY_KEY, (prev) => ({
        authenticated: false,
        auth_required: prev?.auth_required ?? true,
        user: null,
      }));
      void queryClient.invalidateQueries({ queryKey: AUTH_ME_QUERY_KEY });

      if (location.pathname !== '/login') {
        navigate('/login', {
          replace: true,
          state: { from: currentFrom },
        });
      }
    };

    window.addEventListener('mf:unauthorized', handleUnauthorized);
    return () => {
      window.removeEventListener('mf:unauthorized', handleUnauthorized);
    };
  }, [queryClient, navigate, location.pathname, currentFrom]);

  if (isLoading) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-[#F4F6FA] px-4 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <div className="text-lg tracking-tight select-none">
          <span className="font-bold text-slate-900 dark:text-slate-100">
            minhas
          </span>
          <span className="font-semibold text-blue-600 dark:text-blue-400">
            finanças
          </span>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin text-blue-600 dark:text-blue-400" />
          <span>Verificando sessão...</span>
        </div>
      </div>
    );
  }

  if (isError) {
    if (error instanceof ApiError && error.status === 401) {
      return <Navigate to="/login" replace state={{ from: currentFrom }} />;
    }

    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#F4F6FA] px-4 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <div className="w-full max-w-sm rounded-2xl border border-slate-200/80 bg-white p-6 text-center shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400">
            <AlertCircle className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Não foi possível verificar sua sessão
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {error instanceof Error
              ? error.message
              : 'Verifique sua conexão com o servidor e tente novamente.'}
          </p>
          <div className="mt-5 flex items-center justify-center gap-2">
            <Button size="sm" onClick={() => void refetch()}>
              <RefreshCw className="h-3.5 w-3.5" />
              Tentar novamente
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                navigate('/login', { replace: true, state: { from: currentFrom } })
              }
            >
              Ir para o login
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!authMe || (!authMe.authenticated && authMe.auth_required)) {
    return <Navigate to="/login" replace state={{ from: currentFrom }} />;
  }

  return <>{children}</>;
}
