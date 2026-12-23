import * as React from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  User,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useAuthMe, useLogin } from '@/hooks/useAuth';
import { useAppState } from '@/stores/appStore';
import { ApiError } from '@/types/common';

function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect x="4" y="13" width="4.5" height="8" rx="1.2" fill="#F59E0B" />
      <rect x="11.5" y="9" width="4.5" height="12" rx="1.2" fill="#2563EB" />
      <rect x="19" y="5" width="4.5" height="16" rx="1.2" fill="#10B981" />
      <path
        d="M3.5 22.5C9.5 25 18 24.5 24.5 20"
        stroke="#2563EB"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M21.5 19.2L25 19.6L23.7 22.8"
        stroke="#2563EB"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function resolveRedirectTarget(state: unknown): string {
  if (state && typeof state === 'object' && 'from' in state) {
    const from = (state as { from?: unknown }).from;
    if (
      typeof from === 'string' &&
      from.startsWith('/') &&
      !from.startsWith('/login')
    ) {
      return from;
    }
    if (from && typeof from === 'object' && 'pathname' in from) {
      const loc = from as {
        pathname?: string;
        search?: string;
        hash?: string;
      };
      if (
        loc.pathname &&
        loc.pathname.startsWith('/') &&
        !loc.pathname.startsWith('/login')
      ) {
        return `${loc.pathname}${loc.search ?? ''}${loc.hash ?? ''}`;
      }
    }
  }
  return '/';
}

export function LoginPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { theme, toggleTheme } = useAppState();
  const { data: authMe, isLoading: isCheckingAuth } = useAuthMe();
  const loginMutation = useLogin();

  const [username, setUsername] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const redirectTo = React.useMemo(
    () => resolveRedirectTarget(location.state),
    [location.state],
  );

  if (isCheckingAuth) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-[#F4F6FA] px-4 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <div className="flex items-center gap-2.5">
          <BrandMark size={28} />
          <span className="text-xl tracking-tight select-none">
            <span className="font-bold text-slate-900 dark:text-slate-100">
              minhas
            </span>
            <span className="font-semibold text-blue-600 dark:text-blue-400">
              finanças
            </span>
          </span>
        </div>
        <div className="mt-4 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin text-blue-600 dark:text-blue-400" />
          <span>Verificando sessão...</span>
        </div>
      </div>
    );
  }

  if (authMe && (authMe.authenticated || !authMe.auth_required)) {
    return <Navigate to={redirectTo} replace />;
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedUsername = username.trim();
    if (!trimmedUsername || !password) {
      setErrorMessage('Informe seu usuário e senha para continuar.');
      return;
    }

    try {
      await loginMutation.mutateAsync({
        username: trimmedUsername,
        password,
      });
      navigate(redirectTo, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401 || err.code === 'INVALID_CREDENTIALS') {
          setErrorMessage(
            'Usuário ou senha incorretos. Verifique suas credenciais e tente novamente.',
          );
        } else {
          setErrorMessage(
            err.message || 'Não foi possível realizar o login. Tente novamente.',
          );
        }
      } else {
        setErrorMessage(
          'Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.',
        );
      }
    }
  };

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-[#F4F6FA] px-4 py-8 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Subtle decorative backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="absolute -left-24 -top-24 h-80 w-80 rounded-full bg-blue-500/10 blur-3xl dark:bg-blue-500/15" />
        <div className="absolute -bottom-24 -right-24 h-80 w-80 rounded-full bg-emerald-500/10 blur-3xl dark:bg-emerald-500/10" />
      </div>

      {/* Theme Toggle */}
      <div className="absolute right-4 top-4 z-10">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={
            theme === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'
          }
          title={theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200/80 bg-white/90 text-slate-600 shadow-xs backdrop-blur-xs transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
        >
          {theme === 'dark' ? (
            <Sun className="h-4 w-4 text-amber-400" />
          ) : (
            <Moon className="h-4 w-4" />
          )}
        </button>
      </div>

      {/* Login Card */}
      <div className="relative z-10 w-full max-w-[400px]">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-lg shadow-slate-900/5 sm:p-8 dark:border-slate-800 dark:bg-slate-900 dark:shadow-black/30">
          {/* Brand Header */}
          <div className="mb-7 flex flex-col items-center text-center">
            <div className="mb-3.5 flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-200/80 bg-slate-50 shadow-xs dark:border-slate-800 dark:bg-slate-950">
              <BrandMark size={30} />
            </div>
            <h1 className="text-2xl tracking-tight select-none">
              <span className="font-bold text-slate-900 dark:text-slate-100">
                minhas
              </span>
              <span className="font-semibold text-blue-600 dark:text-blue-400">
                finanças
              </span>
            </h1>
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
              Acesse sua conta pessoal na nuvem
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs leading-relaxed text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="login-username">Usuário</Label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                <Input
                  id="login-username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  autoFocus
                  required
                  placeholder="Digite seu usuário"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  disabled={loginMutation.isPending}
                  className="h-10 pl-9"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="login-password">Senha</Label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                <Input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  placeholder="Digite sua senha"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={loginMutation.isPending}
                  className="h-10 pl-9 pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  title={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  tabIndex={-1}
                  className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              disabled={loginMutation.isPending}
              className="mt-2 h-10 w-full rounded-xl text-sm font-semibold"
            >
              {loginMutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Entrando...
                </>
              ) : (
                'Entrar'
              )}
            </Button>
          </form>

          <div className="mt-6 flex items-center justify-center gap-1.5 border-t border-slate-100 pt-4 text-[11px] text-slate-400 dark:border-slate-800 dark:text-slate-500">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            <span>Sessão criptografada e protegida contra CSRF</span>
          </div>
        </div>
      </div>
    </div>
  );
}
