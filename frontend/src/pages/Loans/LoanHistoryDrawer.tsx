import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  Check,
  CheckCircle2,
  ExternalLink,
  HandCoins,
  History,
  Info,
  Landmark,
  Layers,
  Link2,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';

import { EmptyState } from '@/components/shared/EmptyState';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { useToast } from '@/components/shared/ToastProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SubCard } from '@/components/ui/card';
import {
  useLoanDetail,
  useRemoveLoanPayment,
  useToggleLoanInstallmentEffective,
} from '@/hooks/useLoans';
import { formatPercentBR } from '@/lib/currency';
import { getDomainTheme } from '@/lib/domainTheme';
import { formatGoalDateBR } from '@/lib/goalUtils';
import { cn } from '@/lib/utils';
import { CategoryIcon } from '@/pages/Categories/CategoryFormDialog';
import {
  formatLoanCetSummary,
  getLoanTransactionsUrl,
} from '@/pages/Loans/loanMath';
import { useAppState } from '@/stores/appStore';
import { ApiError } from '@/types/common';
import type { LoanInstallmentOut, LoanOut } from '@/types/loans';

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
  const navigate = useNavigate();
  const { privacyMode, showPercentagesInPrivacy } = useAppState();
  const hidePercent = privacyMode && !showPercentagesInPrivacy;
  const { toast } = useToast();
  const loansTheme = getDomainTheme('loans');

  const { data: detail, isLoading, isError, error, refetch } = useLoanDetail(
    open ? loanId : null,
  );
  const removePaymentMutation = useRemoveLoanPayment();
  const toggleInstallmentMutation = useToggleLoanInstallmentEffective();

  const [confirmDeleteId, setConfirmDeleteId] = React.useState<number | null>(
    null,
  );
  const [togglingTxId, setTogglingTxId] = React.useState<number | null>(null);

  React.useEffect(() => {
    if (!open) {
      setConfirmDeleteId(null);
      setTogglingTxId(null);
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

  const handleToggleInstallment = async (inst: LoanInstallmentOut) => {
    if (!detail || togglingTxId !== null) return;
    setTogglingTxId(inst.transaction_id);
    const wasEffective = inst.is_effective;

    try {
      const updated = await toggleInstallmentMutation.mutateAsync({
        loanId: detail.id,
        transactionId: inst.transaction_id,
      });

      if (!wasEffective) {
        if (updated.status === 'paid') {
          toast.success(
            '🎉 Empréstimo quitado!',
            detail.direction === 'lent'
              ? `Todas as parcelas de "${detail.counterparty_name}" foram recebidas e efetivadas!`
              : `Todas as parcelas com "${detail.counterparty_name}" foram pagas e efetivadas!`,
            5000,
          );
        } else {
          toast.success(
            'Parcela efetivada',
            `Parcela ${inst.installment_number}/${inst.installment_total} marcada como efetivada no extrato.`,
          );
        }
      } else {
        toast.success(
          'Parcela estornada',
          `Parcela ${inst.installment_number}/${inst.installment_total} voltou para pendente.`,
        );
      }
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Não foi possível atualizar esta parcela.';
      toast.error('Erro ao atualizar parcela', msg);
    } finally {
      setTogglingTxId(null);
    }
  };

  if (!open) return null;

  const isLent = detail?.direction === 'lent';
  const clampedProgress = detail
    ? Math.min(100, Math.max(0, detail.progress_percent))
    : 0;
  const cetSummary = detail ? formatLoanCetSummary(detail, hidePercent) : null;
  const sortedInstallments = detail
    ? [...detail.installments].sort(
        (a, b) => a.installment_number - b.installment_number,
      )
    : [];
  const showMaterializedView = Boolean(detail?.has_materialized_installments);

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[1px] transition-opacity"
        onMouseDown={() => onOpenChange(false)}
        aria-hidden="true"
      />

      {/* Right Slide-over Drawer (500px) */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="loan-history-drawer-title"
        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[500px] flex-col border-l border-slate-200 bg-[var(--surface-card)] shadow-2xl dark:border-slate-800"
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
                  {detail
                    ? detail.counterparty_name
                    : 'Parcelas e histórico do empréstimo'}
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
                  (showMaterializedView
                    ? 'Parcelas integradas aos Lançamentos'
                    : isLent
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
              <div className="h-36 animate-pulse rounded-xl bg-slate-200/80 dark:bg-slate-800" />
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
                  : 'Não foi possível carregar os detalhes.'}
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
                {/* Badges de Categoria Especial e Conta vinculada */}
                {(detail.category_name || detail.account_name) && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {detail.category_name && (
                        <Badge
                          variant="secondary"
                          className="gap-1.5 px-2 py-0.5 text-[11px] font-medium"
                        >
                          <CategoryIcon
                            name={detail.category_icon || '🤝'}
                            className="h-3.5 w-3.5"
                          />
                          <span>{detail.category_name}</span>
                        </Badge>
                      )}
                      {detail.account_name && (
                        <Badge
                          variant="secondary"
                          className="gap-1 px-2 py-0.5 text-[11px] font-medium"
                        >
                          <Landmark className="h-3 w-3 text-cyan-700 dark:text-cyan-400" />
                          <span>{detail.account_name}</span>
                        </Badge>
                      )}
                    </div>

                    {showMaterializedView && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenChange(false);
                          navigate(getLoanTransactionsUrl(detail));
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-700 transition-colors hover:text-cyan-800 dark:text-cyan-300 dark:hover:text-cyan-200 cursor-pointer"
                      >
                        <span>Ver no Extrato</span>
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                )}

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

                {/* Valor solicitado, Valor da parcela e CET */}
                <div className="grid grid-cols-2 gap-2 border-t border-[var(--border-hairline)] pt-2.5 text-[11px] sm:grid-cols-3">
                  <div className="space-y-0.5">
                    <span className="text-[var(--text-secondary)]">
                      Valor solicitado
                    </span>
                    <div>
                      <MoneyValue
                        cents={detail.principal_cents}
                        size="xs"
                        tone="muted"
                      />
                    </div>
                  </div>

                  <div className="space-y-0.5">
                    <span className="text-[var(--text-secondary)]">
                      Valor da parcela
                    </span>
                    <div>
                      <MoneyValue cents={detail.installment_cents} size="xs" />
                    </div>
                  </div>

                  {detail.total_interest_cents > 0 && (
                    <div className="space-y-0.5">
                      <span className="text-[var(--text-secondary)]">
                        Total de juros
                      </span>
                      <div>
                        <MoneyValue
                          cents={detail.total_interest_cents}
                          size="xs"
                          tone={isLent ? 'income' : 'expense'}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {cetSummary && (
                  <p className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                    {cetSummary}
                  </p>
                )}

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

                {/* Metadados de datas */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2.5 text-[11px] text-[var(--text-secondary)]">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-3 w-3" />
                    Início: {formatGoalDateBR(detail.start_date)}
                  </span>
                  <span>
                    {detail.final_due_date && detail.installments_count > 1
                      ? `Último venc.: ${formatGoalDateBR(detail.final_due_date)}`
                      : detail.due_date
                        ? `Vencimento: ${formatGoalDateBR(detail.due_date)}`
                        : 'Sem vencimento'}
                  </span>
                </div>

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

              {/* MODO PARCELADO (Empréstimos v2 integrados a Lançamentos) */}
              {showMaterializedView ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                      Parcelas geradas ({sortedInstallments.length})
                    </h3>
                    <Badge
                      variant="secondary"
                      className="gap-1 px-2 py-0.5 text-[10px] tabular-nums"
                    >
                      <Layers className="h-2.5 w-2.5" />
                      {detail.paid_installments_count}/
                      {detail.installments_count}{' '}
                      {isLent ? 'recebidas' : 'pagas'}
                    </Badge>
                  </div>

                  {detail.start_installment > 1 && (
                    <div className="flex items-start gap-2 rounded-xl border border-slate-200/80 bg-slate-50/80 px-3 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-700 dark:text-cyan-400" />
                      <span>
                        {detail.start_installment === 2
                          ? 'Parcela 1 registrada como paga anteriormente.'
                          : `Parcelas 1 a ${detail.start_installment - 1} registradas como pagas anteriormente.`}
                      </span>
                    </div>
                  )}

                  {sortedInstallments.length === 0 ? (
                    <EmptyState
                      compact
                      domain="loans"
                      icon={<Layers className="h-4 w-4" />}
                      title="Nenhuma parcela vinculada"
                      description={
                        detail.status === 'cancelled'
                          ? 'As parcelas pendentes foram removidas ao cancelar este empréstimo.'
                          : 'Nenhuma parcela encontrada nos Lançamentos para este empréstimo.'
                      }
                    />
                  ) : (
                    <ul className="space-y-2">
                      {sortedInstallments.map((inst) => {
                        const isTogglingThis =
                          togglingTxId === inst.transaction_id;
                        const disabledAction =
                          detail.status === 'cancelled' ||
                          togglingTxId !== null;

                        return (
                          <li
                            key={inst.transaction_id}
                            className={cn(
                              'flex items-center justify-between gap-3 rounded-xl border p-3 transition-colors',
                              inst.is_effective
                                ? 'border-emerald-200/80 bg-emerald-50/35 dark:border-emerald-900/50 dark:bg-emerald-950/20'
                                : inst.is_overdue
                                  ? 'border-red-200/80 bg-red-50/35 dark:border-red-900/50 dark:bg-red-950/20'
                                  : 'border-[var(--border-hairline)] bg-[var(--surface-subcard)]/45',
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span
                                className={cn(
                                  'inline-flex h-8 min-w-[44px] shrink-0 items-center justify-center rounded-lg px-1.5 text-[11px] font-bold tabular-nums',
                                  inst.is_effective
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300'
                                    : inst.is_overdue
                                      ? 'bg-red-500/15 text-red-700 dark:bg-red-400/20 dark:text-red-300'
                                      : 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
                                )}
                              >
                                {inst.installment_number}/
                                {inst.installment_total}
                              </span>

                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-100">
                                    {formatGoalDateBR(inst.date_due)}
                                  </span>
                                  {inst.is_effective ? (
                                    <Badge
                                      variant="success"
                                      className="px-1.5 py-0 text-[10px]"
                                    >
                                      Efetivada
                                    </Badge>
                                  ) : inst.is_overdue ? (
                                    <Badge
                                      variant="destructive"
                                      className="px-1.5 py-0 text-[10px]"
                                    >
                                      Vencida
                                    </Badge>
                                  ) : (
                                    <Badge
                                      variant="secondary"
                                      className="px-1.5 py-0 text-[10px]"
                                    >
                                      Pendente
                                    </Badge>
                                  )}
                                </div>

                                {inst.is_effective && inst.date_effective && (
                                  <p className="text-[10px] text-[var(--text-secondary)]">
                                    Efetivada em{' '}
                                    {formatGoalDateBR(inst.date_effective)}
                                  </p>
                                )}
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-2">
                              <MoneyValue
                                cents={inst.amount_cents}
                                size="sm"
                                tone={
                                  inst.is_effective
                                    ? isLent
                                      ? 'income'
                                      : 'default'
                                    : 'default'
                                }
                              />

                              {detail.status !== 'cancelled' && (
                                <button
                                  type="button"
                                  disabled={disabledAction}
                                  onClick={() =>
                                    void handleToggleInstallment(inst)
                                  }
                                  className={cn(
                                    'inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer',
                                    inst.is_effective
                                      ? 'border border-slate-200 bg-white text-slate-600 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-amber-700 dark:hover:bg-amber-950/40 dark:hover:text-amber-300'
                                      : isLent
                                        ? 'bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400'
                                        : 'bg-cyan-700 text-white hover:bg-cyan-800 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400',
                                  )}
                                  title={
                                    inst.is_effective
                                      ? 'Estornar efetivação desta parcela'
                                      : 'Efetivar esta parcela agora'
                                  }
                                >
                                  {isTogglingThis ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : inst.is_effective ? (
                                    <RotateCcw className="h-3 w-3" />
                                  ) : (
                                    <Check className="h-3 w-3" />
                                  )}
                                  <span>
                                    {inst.is_effective
                                      ? 'Estornar'
                                      : 'Efetivar'}
                                  </span>
                                </button>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ) : (
                <>
                  {/* MODO LEGADO (pagamentos manuais) */}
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
                                        ·{' '}
                                        {formatGoalDateBR(payment.payment_date)}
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
            </>
          )}
        </div>
      </aside>
    </>
  );
}
