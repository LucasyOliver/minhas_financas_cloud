import * as React from 'react';
import {
  AlertCircle,
  ArrowRight,
  Landmark,
  RefreshCw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { MoneyValue, type MoneyTone } from '@/components/shared/MoneyValue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SubCard } from '@/components/ui/card';
import { useBalanceBreakdown } from '@/hooks/useReports';
import { MONTH_NAMES_PT } from '@/lib/currency';
import { cn } from '@/lib/utils';
import type { DateReference } from '@/types/budgets';
import { ApiError } from '@/types/common';
import type { BudgetForecastMode } from '@/types/profiles';

interface BalanceBreakdownDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  year: number;
  month: number;
  dateReference: DateReference;
  includePending: boolean;
  onOpenConfig?: () => void;
}

const DATE_REF_LABELS: Record<DateReference, string> = {
  due: 'Vencimento',
  transaction: 'Lançamento',
  effective: 'Efetivação',
};

const BUDGET_MODE_LABELS: Record<BudgetForecastMode, string> = {
  remaining_only: 'Saldo disponível',
  total_marked: 'Total marcado',
};

interface BreakdownRowProps {
  sign?: '+' | '-' | '±' | '';
  label: string;
  hint?: string;
  cents: number;
  tone?: MoneyTone;
  muted?: boolean;
  onClick?: () => void;
}

function BreakdownRow({
  sign = '',
  label,
  hint,
  cents,
  tone = 'default',
  muted = false,
  onClick,
}: BreakdownRowProps) {
  const signClass =
    sign === '+'
      ? 'text-emerald-600 dark:text-emerald-400'
      : sign === '-'
        ? 'text-red-600 dark:text-red-400'
        : 'text-slate-400 dark:text-slate-500';

  const content = (
    <>
      <div className="flex min-w-0 items-start gap-2.5">
        <span
          aria-hidden="true"
          className={cn(
            'mt-0.5 inline-flex w-3.5 shrink-0 justify-center text-xs font-bold',
            muted ? 'text-slate-400 dark:text-slate-500' : signClass,
          )}
        >
          {sign}
        </span>
        <div className="min-w-0">
          <p
            className={cn(
              'text-sm leading-snug',
              muted
                ? 'text-[var(--text-secondary)]'
                : 'font-medium text-slate-800 dark:text-slate-200',
            )}
          >
            {label}
          </p>
          {hint && (
            <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-secondary)]">
              {hint}
            </p>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <MoneyValue
          cents={cents}
          size="sm"
          tone={muted ? 'muted' : tone}
          className={cn(muted && 'opacity-80')}
        />
        {onClick && (
          <ArrowRight className="h-3.5 w-3.5 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-blue-500 dark:text-slate-600 dark:group-hover:text-blue-400" />
        )}
      </div>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="group flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-slate-800/60 cursor-pointer"
      >
        {content}
      </button>
    );
  }

  return (
    <div className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2">
      {content}
    </div>
  );
}

function BreakdownSkeleton() {
  return (
    <div className="space-y-5">
      {[0, 1].map((blockIdx) => (
        <div key={blockIdx} className="space-y-2.5">
          <div className="h-3.5 w-36 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
          <div className="space-y-2 rounded-xl border border-[var(--border-hairline)] p-3">
            {[0, 1, 2, 3].map((rowIdx) => (
              <div
                key={rowIdx}
                className="flex items-center justify-between gap-4 py-1"
              >
                <div className="h-4 w-44 animate-pulse rounded bg-slate-200/80 dark:bg-slate-800" />
                <div className="h-4 w-24 animate-pulse rounded bg-slate-200/80 dark:bg-slate-800" />
              </div>
            ))}
            <div className="mt-2 h-12 w-full animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function BalanceBreakdownDialog({
  open,
  onOpenChange,
  year,
  month,
  dateReference,
  includePending,
  onOpenConfig,
}: BalanceBreakdownDialogProps) {
  const navigate = useNavigate();

  const { data, isLoading, isFetching, isError, error, refetch } =
    useBalanceBreakdown(
      {
        year,
        month,
        date_reference: dateReference,
        include_pending: includePending,
      },
      { enabled: open },
    );

  React.useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onOpenChange]);

  if (!open) return null;

  const monthLabel = `${MONTH_NAMES_PT[month - 1] ?? ''} de ${year}`;

  const navigateAndClose = (path: string) => {
    onOpenChange(false);
    navigate(path);
  };

  const hasExcludedAccounts =
    data !== undefined &&
    (data.excluded_accounts_balance_cents !== 0 ||
      data.excluded_accounts_projected_cents !== 0);

  const hasBudgetForecastRows =
    data !== undefined &&
    (data.forecast_budgets_income_cents > 0 ||
      data.forecast_budgets_expense_cents > 0);

  const budgetModeLabel = data
    ? BUDGET_MODE_LABELS[data.budget_forecast_mode]
    : '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[1px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onOpenChange(false);
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="balance-breakdown-title"
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-[var(--surface-card)] shadow-2xl dark:border-slate-800"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-hairline)] px-6 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="balance-breakdown-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                Detalhamento do saldo
              </h2>
              {isFetching && !isLoading && (
                <RefreshCw
                  className="h-3.5 w-3.5 animate-spin text-slate-400"
                  aria-label="Atualizando detalhamento"
                />
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary" className="text-[11px]">
                {monthLabel}
              </Badge>
              <Badge variant="outline" className="text-[11px]">
                Ref.: {DATE_REF_LABELS[dateReference]}
              </Badge>
              {data && (
                <>
                  <Badge variant="outline" className="text-[11px]">
                    Orçamentos: {budgetModeLabel}
                  </Badge>
                  {!data.include_opening_balance && (
                    <Badge variant="warning" className="text-[11px]">
                      Sem saldo inicial
                    </Badge>
                  )}
                  {!data.include_pending && (
                    <Badge variant="secondary" className="text-[11px]">
                      Previsto desativado
                    </Badge>
                  )}
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
            aria-label="Fechar detalhamento"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {isLoading ? (
            <BreakdownSkeleton />
          ) : isError || !data ? (
            <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400">
                <AlertCircle className="h-5 w-5" />
              </span>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Não foi possível carregar o detalhamento
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {error instanceof ApiError
                    ? error.message
                    : 'Verifique a conexão com o servidor e tente novamente.'}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => refetch()}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Tentar novamente
              </Button>
            </div>
          ) : (
            <>
              {/* Bloco 1 — Consolidado (até Saldo atual) */}
              <section aria-label="Consolidado até saldo atual" className="space-y-2">
                <div className="flex items-center justify-between px-0.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    1. Consolidado (efetivado)
                  </h3>
                  <span className="text-[11px] text-[var(--text-secondary)]">
                    Contas no saldo geral
                  </span>
                </div>

                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] p-2">
                  <div className="divide-y divide-[var(--border-hairline)]">
                    <BreakdownRow
                      label="Saldo inicial"
                      hint={
                        data.include_opening_balance
                          ? 'Acumulado de meses anteriores'
                          : '(desconsiderado no total)'
                      }
                      cents={data.opening_cents}
                      tone={data.opening_cents < 0 ? 'expense' : 'default'}
                      muted={!data.include_opening_balance}
                    />

                    <BreakdownRow
                      sign="+"
                      label="Receitas efetivadas"
                      cents={data.effective_income_cents}
                      tone="income"
                      onClick={() =>
                        navigateAndClose(
                          '/transactions?type=income&is_effective=true',
                        )
                      }
                    />

                    {data.ignored_income_cents > 0 && (
                      <BreakdownRow
                        sign="+"
                        label="Receitas não somadas (ignoradas)"
                        hint="Entram no saldo da conta, mas são ignoradas em KPIs e gráficos"
                        cents={data.ignored_income_cents}
                        tone="muted"
                        muted
                      />
                    )}

                    {data.effective_transfers_in_cents > 0 && (
                      <BreakdownRow
                        sign="+"
                        label="Transf. creditadas efetivadas"
                        cents={data.effective_transfers_in_cents}
                        tone="income"
                      />
                    )}

                    {data.effective_transfers_out_cents > 0 && (
                      <BreakdownRow
                        sign="-"
                        label="Transf. debitadas efetivadas"
                        cents={data.effective_transfers_out_cents}
                        tone="expense"
                      />
                    )}

                    <BreakdownRow
                      sign="-"
                      label="Despesas pagas"
                      cents={data.effective_expense_cents}
                      tone="expense"
                      onClick={() =>
                        navigateAndClose(
                          '/transactions?type=expense&is_effective=true',
                        )
                      }
                    />

                    {data.ignored_expense_cents > 0 && (
                      <BreakdownRow
                        sign="-"
                        label="Despesas não somadas (ignoradas)"
                        hint="Entram no saldo da conta, mas são ignoradas em KPIs e gráficos"
                        cents={data.ignored_expense_cents}
                        tone="muted"
                        muted
                      />
                    )}

                    {data.paid_invoices_cents > 0 && (
                      <BreakdownRow
                        sign="-"
                        label="Faturas pagas"
                        cents={data.paid_invoices_cents}
                        tone="expense"
                        onClick={() => navigateAndClose('/cards')}
                      />
                    )}
                  </div>

                  <SubCard className="mt-2 flex items-center justify-between gap-4 px-3.5 py-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        = Saldo atual
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        Resultado consolidado nas contas ativas
                      </p>
                    </div>
                    <MoneyValue
                      cents={data.current_balance_cents}
                      size="lg"
                      tone="balance"
                    />
                  </SubCard>
                </div>
              </section>

              {/* Bloco 2 — Previsto (até Saldo previsto) */}
              <section aria-label="Previsto até saldo previsto" className="space-y-2">
                <div className="flex items-center justify-between px-0.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    2. Previsto (a efetivar)
                  </h3>
                  <span className="text-[11px] text-[var(--text-secondary)]">
                    A partir do saldo atual
                  </span>
                </div>

                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] p-2">
                  <div className="divide-y divide-[var(--border-hairline)]">
                    <BreakdownRow
                      sign="+"
                      label="Receitas pendentes"
                      cents={data.pending_income_cents}
                      tone="income"
                      onClick={() =>
                        navigateAndClose(
                          '/transactions?type=income&is_effective=false',
                        )
                      }
                    />

                    {data.pending_ignored_income_cents > 0 && (
                      <BreakdownRow
                        sign="+"
                        label="Receitas pendentes ignoradas"
                        hint="Compõem o saldo previsto, mas não somam em KPIs e gráficos"
                        cents={data.pending_ignored_income_cents}
                        tone="muted"
                        muted
                      />
                    )}

                    {data.pending_transfers_in_cents > 0 && (
                      <BreakdownRow
                        sign="+"
                        label="Transf. creditadas pendentes"
                        cents={data.pending_transfers_in_cents}
                        tone="income"
                      />
                    )}

                    {data.pending_transfers_out_cents > 0 && (
                      <BreakdownRow
                        sign="-"
                        label="Transf. debitadas pendentes"
                        cents={data.pending_transfers_out_cents}
                        tone="expense"
                      />
                    )}

                    <BreakdownRow
                      sign="-"
                      label="Despesas pendentes"
                      cents={data.pending_expense_cents}
                      tone="expense"
                      onClick={() =>
                        navigateAndClose(
                          '/transactions?type=expense&is_effective=false',
                        )
                      }
                    />

                    {data.pending_ignored_expense_cents > 0 && (
                      <BreakdownRow
                        sign="-"
                        label="Despesas pendentes ignoradas"
                        hint="Compõem o saldo previsto, mas não somam em KPIs e gráficos"
                        cents={data.pending_ignored_expense_cents}
                        tone="muted"
                        muted
                      />
                    )}

                    {data.open_invoices_cents > 0 && (
                      <BreakdownRow
                        sign="-"
                        label="Faturas em aberto"
                        cents={data.open_invoices_cents}
                        tone="expense"
                        onClick={() => navigateAndClose('/cards')}
                      />
                    )}

                    {hasBudgetForecastRows ? (
                      <>
                        {data.forecast_budgets_income_cents > 0 && (
                          <BreakdownRow
                            sign="+"
                            label="Orçamentos de receitas previstos"
                            hint={`Modo: ${budgetModeLabel}`}
                            cents={data.forecast_budgets_income_cents}
                            tone="income"
                            onClick={() => navigateAndClose('/budgets')}
                          />
                        )}
                        {data.forecast_budgets_expense_cents > 0 && (
                          <BreakdownRow
                            sign="-"
                            label="Orçamentos de despesas previstos"
                            hint={`Modo: ${budgetModeLabel}`}
                            cents={data.forecast_budgets_expense_cents}
                            tone="expense"
                            onClick={() => navigateAndClose('/budgets')}
                          />
                        )}
                      </>
                    ) : (
                      <BreakdownRow
                        sign="±"
                        label="Orçamentos previstos"
                        hint={`Modo: ${budgetModeLabel}`}
                        cents={data.forecast_budgets_impact_cents}
                        tone="muted"
                        muted
                        onClick={() => navigateAndClose('/budgets')}
                      />
                    )}
                  </div>

                  <SubCard className="mt-2 flex items-center justify-between gap-4 px-3.5 py-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        = Saldo previsto
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        Projeção considerando pendentes, faturas e orçamentos
                      </p>
                    </div>
                    <MoneyValue
                      cents={data.projected_balance_cents}
                      size="lg"
                      tone="balance"
                    />
                  </SubCard>
                </div>
              </section>

              {/* Bloco 3 — Contas fora do saldo geral */}
              {hasExcludedAccounts && (
                <section
                  aria-label="Contas fora do saldo geral"
                  className="space-y-2"
                >
                  <h3 className="px-0.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    3. Contas fora do saldo geral
                  </h3>

                  <button
                    type="button"
                    onClick={() => navigateAndClose('/accounts')}
                    className="group w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-xl cursor-pointer"
                  >
                    <SubCard className="transition-colors group-hover:border-blue-500/35">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            <Landmark className="h-4 w-4" />
                          </span>
                          <div>
                            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                              Reservas / contas excluídas do saldo geral
                            </p>
                            <p className="text-xs text-[var(--text-secondary)]">
                              Contas com &ldquo;Incluir no saldo geral&rdquo;
                              desativado não somam nos totais acima.
                            </p>
                          </div>
                        </div>
                        <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-blue-600 dark:group-hover:text-blue-400" />
                      </div>

                      <div className="mt-3 grid grid-cols-1 gap-2 border-t border-[var(--border-hairline)] pt-3 sm:grid-cols-2">
                        <div className="flex items-center justify-between rounded-lg bg-[var(--surface-card)] px-3 py-2">
                          <span className="text-xs text-[var(--text-secondary)]">
                            Saldo atual
                          </span>
                          <MoneyValue
                            cents={data.excluded_accounts_balance_cents}
                            size="sm"
                            tone={
                              data.excluded_accounts_balance_cents < 0
                                ? 'expense'
                                : 'default'
                            }
                          />
                        </div>
                        <div className="flex items-center justify-between rounded-lg bg-[var(--surface-card)] px-3 py-2">
                          <span className="text-xs text-[var(--text-secondary)]">
                            Saldo previsto
                          </span>
                          <MoneyValue
                            cents={data.excluded_accounts_projected_cents}
                            size="sm"
                            tone={
                              data.excluded_accounts_projected_cents < 0
                                ? 'expense'
                                : 'default'
                            }
                          />
                        </div>
                      </div>
                    </SubCard>
                  </button>
                </section>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-[var(--border-hairline)] bg-slate-50/70 px-6 py-3.5 dark:bg-slate-900/80">
          {onOpenConfig ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                onOpenChange(false);
                onOpenConfig();
              }}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Configurar cálculo
            </Button>
          ) : (
            <span />
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            Fechar
          </Button>
        </div>
      </div>
    </div>
  );
}
