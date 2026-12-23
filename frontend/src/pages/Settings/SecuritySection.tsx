import * as React from 'react';
import {
  AlertCircle,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
  ShieldCheck,
  User,
} from 'lucide-react';

import { useToast } from '@/components/shared/ToastProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useAuthMe, useChangePassword, useLogout } from '@/hooks/useAuth';
import { ApiError } from '@/types/common';

const MIN_PASSWORD_LENGTH = 8;

export function SecuritySection() {
  const { data: authMe, isLoading } = useAuthMe();
  const changePasswordMutation = useChangePassword();
  const logoutMutation = useLogout();
  const { toast } = useToast();

  const [currentPassword, setCurrentPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');

  const [showCurrent, setShowCurrent] = React.useState(false);
  const [showNew, setShowNew] = React.useState(false);
  const [showConfirm, setShowConfirm] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);

  if (isLoading || !authMe?.authenticated || !authMe.user) {
    return null;
  }

  const { user } = authMe;
  const fullName = `${user.first_name} ${user.last_name}`.trim();
  const displayName = fullName || user.username;
  const initials = (fullName || user.username)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  const passwordMeetsMinLength = newPassword.length >= MIN_PASSWORD_LENGTH;
  const passwordsMismatch =
    confirmPassword.length > 0 && newPassword !== confirmPassword;

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    if (!currentPassword) {
      setFormError('Informe sua senha atual.');
      return;
    }

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setFormError(
        `A nova senha deve ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`,
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      setFormError('A confirmação da nova senha não confere.');
      return;
    }

    if (newPassword === currentPassword) {
      setFormError('A nova senha deve ser diferente da senha atual.');
      return;
    }

    try {
      await changePasswordMutation.mutateAsync({
        current_password: currentPassword,
        new_password: newPassword,
      });

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowCurrent(false);
      setShowNew(false);
      setShowConfirm(false);

      toast.success(
        'Senha alterada com sucesso',
        'Sua nova senha já está ativa para os próximos acessos.',
      );
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : 'Não foi possível alterar a senha. Tente novamente.';
      setFormError(message);
      toast.error('Erro ao alterar senha', message);
    }
  };

  const handleLogout = async () => {
    try {
      await logoutMutation.mutateAsync();
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : 'Não foi possível encerrar a sessão. Tente novamente.';
      toast.error('Erro ao sair', message);
    }
  };

  return (
    <Card id="security">
      <CardHeader className="flex-wrap">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div>
            <CardTitle>Segurança e Conta</CardTitle>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Gerencie sua sessão pessoal na nuvem e mantenha sua senha protegida.
            </p>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {/* Logged-in User Summary */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-600 text-sm font-semibold text-white shadow-xs dark:bg-blue-500">
              {initials || <User className="h-4 w-4" />}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {displayName}
                </span>
                <Badge variant="success" className="text-[10px]">
                  Sessão ativa
                </Badge>
              </div>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                @{user.username}
                {user.email ? ` • ${user.email}` : ''}
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleLogout()}
            disabled={logoutMutation.isPending}
            className="border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40 dark:hover:text-red-300"
          >
            {logoutMutation.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <LogOut className="h-3.5 w-3.5" />
            )}
            Encerrar Sessão
          </Button>
        </div>

        {/* Change Password Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-slate-500 dark:text-slate-400" />
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Alterar Senha
            </h4>
          </div>

          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="security-current-password">Senha atual *</Label>
              <div className="relative">
                <Input
                  id="security-current-password"
                  type={showCurrent ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Digite sua senha atual"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  disabled={changePasswordMutation.isPending}
                  className="pr-9"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowCurrent((prev) => !prev)}
                  aria-label={
                    showCurrent ? 'Ocultar senha atual' : 'Mostrar senha atual'
                  }
                  tabIndex={-1}
                  className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  {showCurrent ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="security-new-password">Nova senha *</Label>
              <div className="relative">
                <Input
                  id="security-new-password"
                  type={showNew ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Mínimo 8 caracteres"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  disabled={changePasswordMutation.isPending}
                  minLength={MIN_PASSWORD_LENGTH}
                  className="pr-9"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowNew((prev) => !prev)}
                  aria-label={
                    showNew ? 'Ocultar nova senha' : 'Mostrar nova senha'
                  }
                  tabIndex={-1}
                  className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  {showNew ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              <p className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                {passwordMeetsMinLength && (
                  <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                )}
                <span>Mínimo de {MIN_PASSWORD_LENGTH} caracteres</span>
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="security-confirm-password">
                Confirmar nova senha *
              </Label>
              <div className="relative">
                <Input
                  id="security-confirm-password"
                  type={showConfirm ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Repita a nova senha"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  disabled={changePasswordMutation.isPending}
                  minLength={MIN_PASSWORD_LENGTH}
                  className="pr-9"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((prev) => !prev)}
                  aria-label={
                    showConfirm
                      ? 'Ocultar confirmação de senha'
                      : 'Mostrar confirmação de senha'
                  }
                  tabIndex={-1}
                  className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  {showConfirm ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              {passwordsMismatch && (
                <p className="text-[11px] text-red-600 dark:text-red-400">
                  As senhas não conferem.
                </p>
              )}
            </div>
          </div>

          <div className="flex justify-end">
            <Button
              type="submit"
              size="sm"
              disabled={changePasswordMutation.isPending}
            >
              {changePasswordMutation.isPending ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Salvando...
                </>
              ) : (
                <>
                  <KeyRound className="h-3.5 w-3.5" />
                  Alterar Senha
                </>
              )}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
