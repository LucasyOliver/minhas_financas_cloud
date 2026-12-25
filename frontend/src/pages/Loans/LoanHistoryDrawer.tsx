import * as React from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  HandCoins,
  History,
  Link2,
  Plus,
  Trash2,
  X,
} from 'lucide-react';

import { EmptyState } from '@/components/shared/EmptyState';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { useToast } from '@/components/shared/ToastProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SubCard } from '@/components/ui/card';
import { useLoanDetail, useRemoveLoanPayment } from '@/hooks/useLoans';
import { formatPercentBR } from '@/lib/currency';
import { getDomainTheme } from '@/lib/domainTheme';
import { formatGoalDateBR } from '@/lib/goalUtils';
import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';
import { ApiError } from '@/types/common';
import type { LoanOut } from '@/types/loans';

export interface LoanHistoryDrawerProps {
  loanId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNewPayment: (loan: LoanOut) => void;
  disableEscape?: boolean;
}

export function LoanHistoryDrawer({
  loanId,
  open,
  onOpenChange,
  onNewPayment,
  disableEscape = false,
}: LoanHistoryDrawerProps) {
  const { privacyMode, showPercentagesInPrivacy } = useAppState();
  const hidePercent = privacyMode && !showPercentagesInPrivacy;
  const { toast } = useToast();
  const loansTheme = getDomainTheme('loans');

  const { data: detail, isLoading, isError, error, refetch } = useLoanDetail(
    open ? loanId : null,
  );
  const removePaymentMutation = useRemoveLoanPayment();

  const [confirmDeleteId, setConfirmDeleteId] = React.useState<number | null>(
    null,
  );

  React.useEffect(() => {
    if (!open) {
      setConfirmDeleteId(null);
      return;
    }
    if (disableEscape) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, disableEscape, onOpenChange]);

  const handleConfirmDelete = async (paymentId: number) => {
    if (!detail) return;
    try {
      const wasPaid = detail.status === 'paid';
      const updatedLoan = await removePaymentMutation.mutateAsync({
        loanId: detail.id,
        paymentId,
      });
      setConfirmDeleteId(null);
      toast.success(
        detail.direction === 'lent'
          ? 'Recebimento removido'
          : 'Pagamento removido',
        wasPaid && updatedLoan.status === 'open'
          ? 'O empréstimo foi reaberto automaticamente e o saldo restante foi recalculado.'
          : 'O saldo restante do empréstimo foi recalculado.',
      );
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Não foi possível excluir este registro.';
      toast.error('Erro ao excluir pagamento', msg);
    }
  };

  if (!open) return null;

  const isLent = detail?.direction === 'lent';
  const clampedProgress = detail
    ? Math.min(100, Math.max(0, detail.progress_percent))
    : 0;

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[1px] transition-opacity"
        onMouseDown={() => onOpenChange(false)}
        aria-hidden="true"
      />

      {/* Right Slide-over Drawer (480px) */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="loan-history-drawer-title"
        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[480px] flex-col border-l border-slate-200 bg-[var(--surface-card)] shadow-2xl dark:border-slate-800"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-hairline)] px-6 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className={cn(
                'flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
                detail
                  ? isLent
                    ? 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300'
                    : 'bg-red-500/12 text-red-700 dark:bg-red-400/15 dark:text-red-300'
                  : loansTheme.badge,
              )}
            >
              {detail ? (
                isLent ? (
                  <ArrowUpRight className="h-5 w-5" />
                ) : (
                  <ArrowDownLeft className="h-5 w-5" />
                )
              ) : (
                <HandCoins className="h-5 w-5" />
              )}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h2
                  id="loan-history-drawer-title"
                  className="truncate text-base font-semibold text-slate-900 dark:text-slate-100"
                >
                  {detail ? detail.counterparty_name : 'Histórico do empréstimo'}
                </h2>
                {detail?.status === 'paid' && (
                  <Badge variant="success" className="shrink-0 text-[10px]">
                    Quitado
                  </Badge>
                )}
                {detail?.status === 'cancelled' && (
                  <Badge variant="secondary" className="shrink-0 text-[10px]">
                    Cancelado
                  </Badge>
                )}
                {detail?.is_overdue && (
                  <Badge variant="destructive" className="shrink-0 text-[10px]">
                    Vencido
                  </Badge>
                )}
              </div>
              <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">
                {detail?.description ||
                  (isLent
                    ? 'Histórico de recebimentos'
                    : 'Histórico de pagamentos')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
            aria-label="Fechar histórico"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {isLoading ? (
            <div className="space-y-4">
              <div className="h-32 animate-pulse rounded-xl bg-slate-200/80 dark:bg-slate-800" />
              <div className="space-y-2.5">
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="h-16 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/80"
                  />
                ))}
              </div>
            </div>
          ) : isError || !detail ? (
            <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400">
                <AlertCircle className="h-5 w-5" />
              </span>
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                {error instanceof ApiError
                  ? error.message
                  : 'Não foi possível carregar o histórico.'}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => refetch()}
              >
                Tentar novamente
              </Button>
            </div>
          ) : (
            <>
              {/* Resumo do Empréstimo */}
              <SubCard className="space-y-3 p-4">
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="space-y-0.5">
                    <span className="text-[11px] text-[var(--text-secondary)]">
                      Total combinado
                    </span>
                    <div>
                      <MoneyValue cents={detail.total_expected_cents} size="sm" />
                    </div>
                  </div>
                  <div className="space-y-0.5">
                    <span className="text-[11px] text-[var(--text-secondary)]">
                      {isLent ? 'Recebido' : 'Pago'}
                    </span>
                    <div>
                      <MoneyValue
                        cents={detail.paid_cents}
                        size="sm"
                        tone={isLent ? 'income' : 'default'}
                      />
                    </div>
                  </div>
                  <div className="space-y-0.5">
                    <span className="text-[11px] text-[var(--text-secondary)]">
                      Restante
                    </span>
                    <div>
                      <MoneyValue
                        cents={detail.remaining_cents}
                        size="sm"
                        tone={
                          detail.remaining_cents === 0
                            ? 'muted'
                            : isLent
                              ? 'default'
                              : 'expense'
                        }
                      />
                    </div>
                  </div>
                </div>

                {/* Barra de progresso pill */}
                <div className="flex items-center gap-2.5">
                  <div
                    className="h-4 flex-1 overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800"
                    role="progressbar"
                    aria-valuenow={
                      hidePercent ? undefined : Math.round(clampedProgress)
                    }
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={
                      hidePercent
                        ? `Progresso oculto de ${detail.counterparty_name}`
                        : `Progresso de ${detail.counterparty_name}: ${formatPercentBR(detail.progress_percent)}`
                    }
                  >
                    <div
                      className={cn(
                        'h-full rounded-full transition-[width] duration-500 ease-out',
                        isLent
                          ? 'bg-emerald-500 dark:bg-emerald-400'
                          : detail.is_overdue
                            ? 'bg-red-500 dark:bg-red-400'
                            : 'bg-blue-600 dark:bg-blue-400',
                      )}
                      style={{ width: `${clampedProgress}%` }}
                    />
                  </div>
                  <span className="shrink-0 text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                    {hidePercent
                      ? '••%'
                      : formatPercentBR(detail.progress_percent)}
                  </span>
                </div>

                {/* Metadados */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2.5 text-[11px] text-[var(--text-secondary)]">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-3 w-3" />
                    Início: {formatGoalDateBR(detail.start_date)}
                  </span>
                  <span>
                    {detail.due_date
                      ? `Vencimento: ${formatGoalDateBR(detail.due_date)}`
                      : 'Sem vencimento'}
                  </span>
                </div>

                {detail.interest_rate_bps !== null &&
                  detail.interest_rate_bps > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
                      <span className="inline-flex items-baseline gap-1">
                        <span>Principal:</span>
                        <MoneyValue
                          cents={detail.principal_cents}
                          size="xs"
                          tone="muted"
                          className="text-[11px]"
                        />
                      </span>
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        Juros:{' '}
                        {hidePercent
                          ? '••%'
                          : formatPercentBR(detail.interest_rate_bps / 100)}
                      </span>
                    </div>
                  )}

                {detail.status === 'paid' && (
                  <p className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Empréstimo totalmente quitado!
                  </p>
                )}

                {detail.notes && (
                  <p className="border-t border-[var(--border-hairline)] pt-2 text-xs whitespace-pre-wrap text-slate-600 dark:text-slate-300">
                    {detail.notes}
                  </p>
                )}
              </SubCard>

              {/* Ação rápida quando em aberto */}
              {detail.status === 'open' && (
                <Button
                  type="button"
                  size="sm"
                  className={cn(
                    'w-full',
                    isLent
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400'
                      : loansTheme.cta,
                  )}
                  onClick={() => onNewPayment(detail)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  {isLent ? 'Registrar recebimento' : 'Registrar pagamento'}
                </Button>
              )}

              {/* Lista cronológica de pagamentos */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  {isLent ? 'Recebimentos' : 'Pagamentos'} (
                  {detail.payments.length})
                </h3>

                {detail.payments.length === 0 ? (
                  <EmptyState
                    compact
                    domain="loans"
                    icon={<History className="h-4 w-4" />}
                    title={
                      isLent
                        ? 'Nenhum recebimento registrado'
                        : 'Nenhum pagamento registrado'
                    }
                    description={
                      isLent
                        ? 'Registre recebimentos parciais ou totais para acompanhar a quitação.'
                        : 'Registre pagamentos parciais ou totais para abater o saldo devedor.'
                    }
                    actionLabel={
                      detail.status === 'open'
                        ? isLent
                          ? '+ Registrar recebimento'
                          : '+ Registrar pagamento'
                        : undefined
                    }
                    onAction={
                      detail.status === 'open'
                        ? () => onNewPayment(detail)
                        : undefined
                    }
                  />
                ) : (
                  <ul className="space-y-2">
                    {detail.payments.map((payment) => {
                      const isConfirming = confirmDeleteId === payment.id;

                      return (
                        <li
                          key={payment.id}
                          className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)]/45 p-3 transition-colors"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex min-w-0 items-start gap-2.5">
                              <span
                                className={cn(
                                  'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
                                  isLent
                                    ? 'bg-emerald-500/12 text-emerald-600 dark:bg-emerald-400/15 dark:text-emerald-400'
                                    : 'bg-blue-500/12 text-blue-600 dark:bg-blue-400/15 dark:text-blue-400',
                                )}
                              >
                                {isLent ? (
                                  <ArrowUpRight className="h-4 w-4" />
                                ) : (
                                  <ArrowDownLeft className="h-4 w-4" />
                                )}
                              </span>

                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                                    {isLent ? 'Recebimento' : 'Pagamento'}
                                  </span>
                                  <span className="text-[11px] text-[var(--text-secondary)]">
                                    · {formatGoalDateBR(payment.payment_date)}
                                  </span>
                                </div>

                                {payment.notes && (
                                  <p className="break-words text-xs text-slate-600 dark:text-slate-300">
                                    {payment.notes}
                                  </p>
                                )}

                                {payment.transaction_id !== null && (
                                  <div className="pt-0.5">
                                    <Badge
                                      variant="secondary"
                                      className="max-w-full gap-1 px-2 py-0.5 text-[10px] font-medium"
                                      title={
                                        payment.transaction_description ??
                                        'Lançamento vinculado'
                                      }
                                    >
                                      <Link2 className="h-2.5 w-2.5 shrink-0" />
                                      <span className="truncate">
                                        {payment.transaction_description ||
                                          'Lançamento vinculado'}
                                      </span>
                                    </Badge>
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              <MoneyValue
                                cents={payment.amount_cents}
                                tone={isLent ? 'income' : 'default'}
                                size="sm"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDeleteId(
                                    isConfirming ? null : payment.id,
                                  )
                                }
                                title="Excluir pagamento"
                                aria-label="Excluir pagamento"
                                className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          {isConfirming && (
                            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2.5">
                              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                                {payment.transaction_id !== null
                                  ? 'Excluir registro? O lançamento bancário vinculado permanecerá intacto.'
                                  : 'Confirmar exclusão deste registro?'}
                              </p>
                              <div className="flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2 text-xs"
                                  disabled={removePaymentMutation.isPending}
                                  onClick={() => setConfirmDeleteId(null)}
                                >
                                  Cancelar
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="destructive"
                                  className="h-7 px-2.5 text-xs"
                                  disabled={removePaymentMutation.isPending}
                                  onClick={() =>
                                    void handleConfirmDelete(payment.id)
                                  }
                                >
                                  {removePaymentMutation.isPending
                                    ? 'Excluindo...'
                                    : 'Excluir'}
                                </Button>
                              </div>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
      </aside>
    </>
  );
}
