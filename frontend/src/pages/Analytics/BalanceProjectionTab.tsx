import * as React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  ChevronDown,
  ChevronRight,
  Columns2,
  CreditCard,
  PiggyBank,
  Receipt,
  Repeat,
  RotateCcw,
  Scale,
  Table2,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  LabelList,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { EmptyState } from '@/components/shared/EmptyState';
import { formatMoneyMasked, MoneyValue } from '@/components/shared/MoneyValue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  SubCard,
} from '@/components/ui/card';
import { Switch } from '@/components/ui/form-controls';
import { useBalanceProjection } from '@/hooks/useReports';
import { MONTH_NAMES_PT } from '@/lib/currency';
import { getDomainTheme } from '@/lib/domainTheme';
import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';
import type { DateReference } from '@/types/budgets';
import { ApiError } from '@/types/common';
import type {
  BalanceProjectionMonthOut,
  BalanceProjectionOut,
} from '@/types/reports';

import { formatCompactBRL } from './formatPercent';

export interface BalanceProjectionTabProps {
  year: number;
  month: number;
  dateReference: DateReference;
}

type ProjectionViewMode = 'chart' | 'table' | 'split';
type ProjectionHorizon = 6 | 12 | 24;

interface ProjectionChartRow extends BalanceProjectionMonthOut {
  incomeReais: number;
  expenseReais: number;
  balanceReais: number;
}

const VIEW_MODE_OPTIONS: {
  id: ProjectionViewMode;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'chart', label: 'Gráfico', icon: BarChart3 },
  { id: 'table', label: 'Tabela', icon: Table2 },
  { id: 'split', label: 'Lado a lado', icon: Columns2 },
];

const HORIZON_OPTIONS: { value: ProjectionHorizon; label: string }[] = [
  { value: 6, label: '6 meses' },
  { value: 12, label: '12 meses' },
  { value: 24, label: '24 meses' },
];

const SKELETON_BAR_HEIGHTS = [58, 72, 46, 84, 62, 76, 52, 90, 68, 78, 60, 82];

function formatYAxisTick(reais: number, privacyMode: boolean): string {
  if (privacyMode) {
    return 'R$ ••••';
  }
  const abs = Math.abs(reais);
  const sign = reais < 0 ? '-' : '';
  if (abs >= 1_000_000) {
    const val = (abs / 1_000_000).toLocaleString('pt-BR', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 1,
    });
    return `${sign}R$ ${val} mi`;
  }
  if (abs >= 1_000) {
    const val = (abs / 1_000).toLocaleString('pt-BR', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 1,
    });
    return `${sign}R$ ${val} mil`;
  }
  return `${sign}R$ ${Math.round(abs).toLocaleString('pt-BR')}`;
}

function formatYearMonthLabel(
  ym: string | null,
  points: BalanceProjectionMonthOut[],
): string | null {
  if (!ym) return null;
  const matched = points.find((pt) => pt.month === ym);
  if (matched) return matched.label;
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  const yearNum = Number(parts[0]);
  const monthNum = Number(parts[1]);
  if (!Number.isFinite(yearNum) || !Number.isFinite(monthNum)) return ym;
  const monthName = MONTH_NAMES_PT[monthNum - 1] ?? parts[1];
  return `${monthName.slice(0, 3)}/${String(yearNum).slice(-2)}`;
}

interface BreakdownRowItem {
  key: string;
  label: string;
  cents: number;
  tone: 'income' | 'expense';
  kind: 'materialized' | 'recurrence' | 'card' | 'budget';
}

function getMonthBreakdownItems(
  point: BalanceProjectionMonthOut,
): BreakdownRowItem[] {
  const items: BreakdownRowItem[] = [];
  if (point.materialized_income_cents > 0) {
    items.push({
      key: 'mat-in',
      label: 'Materializados (receitas)',
      cents: point.materialized_income_cents,
      tone: 'income',
      kind: 'materialized',
    });
  }
  if (point.materialized_expense_cents > 0) {
    items.push({
      key: 'mat-out',
      label: 'Materializados (despesas)',
      cents: point.materialized_expense_cents,
      tone: 'expense',
      kind: 'materialized',
    });
  }
  if (point.virtual_recurrence_income_cents > 0) {
    items.push({
      key: 'rec-in',
      label: 'Recorrências fixas (receitas)',
      cents: point.virtual_recurrence_income_cents,
      tone: 'income',
      kind: 'recurrence',
    });
  }
  if (point.virtual_recurrence_expense_cents > 0) {
    items.push({
      key: 'rec-out',
      label: 'Recorrências fixas (despesas)',
      cents: point.virtual_recurrence_expense_cents,
      tone: 'expense',
      kind: 'recurrence',
    });
  }
  if (point.card_invoices_cents > 0) {
    items.push({
      key: 'card-inv',
      label: 'Faturas de cartão',
      cents: point.card_invoices_cents,
      tone: 'expense',
      kind: 'card',
    });
  }
  if (point.budget_income_cents > 0) {
    items.push({
      key: 'bud-in',
      label: 'Orçamentos previstos (receitas)',
      cents: point.budget_income_cents,
      tone: 'income',
      kind: 'budget',
    });
  }
  if (point.budget_expense_cents > 0) {
    items.push({
      key: 'bud-out',
      label: 'Orçamentos previstos (despesas)',
      cents: point.budget_expense_cents,
      tone: 'expense',
      kind: 'budget',
    });
  }
  return items;
}

interface ProjectionTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: ProjectionChartRow }>;
  privacyMode: boolean;
}

function ProjectionChartTooltip({
  active,
  payload,
  privacyMode,
}: ProjectionTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;
  const breakdownItems = getMonthBreakdownItems(point);

  const netToneClass = privacyMode
    ? 'text-slate-700 dark:text-slate-300'
    : point.net_cents > 0
      ? 'text-emerald-600 dark:text-emerald-400'
      : point.net_cents < 0
        ? 'text-red-600 dark:text-red-400'
        : 'text-slate-700 dark:text-slate-300';

  const balanceToneClass = privacyMode
    ? 'text-slate-900 dark:text-slate-100'
    : point.projected_balance_cents < 0
      ? 'text-red-600 dark:text-red-400'
      : 'text-blue-600 dark:text-blue-400';

  return (
    <div className="min-w-[235px] max-w-[280px] rounded-xl border border-slate-200/90 bg-white/95 px-3.5 py-3 text-xs shadow-xl backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-900 dark:text-slate-100">
          {point.label}
        </span>
        {point.is_current_month && (
          <span className="rounded-full bg-indigo-500/12 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-300">
            Mês atual
          </span>
        )}
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="h-2 w-2 rounded-xs bg-emerald-500 dark:bg-emerald-400" />
            Receitas
          </span>
          <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatMoneyMasked(point.income_cents, privacyMode)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="h-2 w-2 rounded-xs bg-red-500 dark:bg-red-400" />
            Despesas
          </span>
          <span className="font-semibold tabular-nums text-red-600 dark:text-red-400">
            {formatMoneyMasked(point.expense_cents, privacyMode)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-500 dark:text-slate-400">Resultado</span>
          <span className={cn('font-semibold tabular-nums', netToneClass)}>
            {formatMoneyMasked(point.net_cents, privacyMode, { signed: true })}
          </span>
        </div>

        <div className="mt-1.5 flex items-center justify-between gap-4 border-t border-slate-100 pt-1.5 dark:border-slate-800">
          <span className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
            <span
              className={cn(
                'h-2 w-2 rounded-full',
                point.projected_balance_cents < 0
                  ? 'bg-red-500'
                  : 'bg-blue-600 dark:bg-blue-400',
              )}
            />
            Saldo previsto
          </span>
          <span className={cn('font-bold tabular-nums', balanceToneClass)}>
            {formatMoneyMasked(point.projected_balance_cents, privacyMode)}
          </span>
        </div>
      </div>

      {breakdownItems.length > 0 && (
        <div className="mt-2.5 border-t border-slate-100 pt-2 dark:border-slate-800">
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Composição do mês
          </p>
          <div className="space-y-1">
            {breakdownItems.map((item) => (
              <div
                key={item.key}
                className="flex items-center justify-between gap-3 text-[11px]"
              >
                <span className="truncate text-slate-500 dark:text-slate-400">
                  {item.label}
                </span>
                <span
                  className={cn(
                    'shrink-0 font-medium tabular-nums',
                    item.tone === 'income'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-700 dark:text-slate-300',
                  )}
                >
                  {formatMoneyMasked(item.cents, privacyMode)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

interface CustomBalanceDotProps {
  cx?: number;
  cy?: number;
  payload?: ProjectionChartRow;
}

interface CustomPointLabelProps {
  x?: number | string;
  y?: number | string;
  value?: number | string;
}

function ProjectionShimmerSkeleton({
  viewMode,
}: {
  viewMode: ProjectionViewMode;
}) {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Carregando projeção">
      {/* 4 KPI Shimmer SubCards */}
      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((idx) => (
            <SubCard key={idx} className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="mf-shimmer h-3.5 w-28 rounded-md bg-slate-200/80 dark:bg-slate-700/70" />
                <div className="mf-shimmer h-7 w-7 rounded-lg bg-slate-200/80 dark:bg-slate-700/70" />
              </div>
              <div className="mf-shimmer h-7 w-36 rounded-lg bg-slate-200/90 dark:bg-slate-700/80" />
              <div className="mf-shimmer h-3 w-40 rounded-md bg-slate-200/70 dark:bg-slate-700/60" />
            </SubCard>
          ))}
        </div>
      </Card>

      {/* Main Content Shimmer */}
      {viewMode === 'table' ? (
        <Card>
          <CardHeader>
            <div className="mf-shimmer h-5 w-44 rounded-md bg-slate-200/80 dark:bg-slate-700/70" />
          </CardHeader>
          <CardContent className="space-y-2.5">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((row) => (
              <div
                key={row}
                className="mf-shimmer h-10 w-full rounded-lg bg-slate-100 dark:bg-slate-800/70"
              />
            ))}
          </CardContent>
        </Card>
      ) : (
        <div
          className={cn(
            'grid grid-cols-1 gap-5',
            viewMode === 'split' && 'xl:grid-cols-12',
          )}
        >
          <Card className={cn(viewMode === 'split' && 'xl:col-span-7')}>
            <CardHeader>
              <div className="space-y-2">
                <div className="mf-shimmer h-5 w-52 rounded-md bg-slate-200/80 dark:bg-slate-700/70" />
                <div className="mf-shimmer h-3.5 w-72 rounded-md bg-slate-200/60 dark:bg-slate-800" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="flex h-[340px] flex-col justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)]/50 p-5">
                <div className="flex flex-1 items-end justify-between gap-2 pt-8">
                  {SKELETON_BAR_HEIGHTS.map((height, idx) => (
                    <div
                      key={idx}
                      className="flex flex-1 items-end justify-center gap-1"
                      style={{ height: '100%' }}
                    >
                      <div
                        className="mf-shimmer w-2.5 rounded-t-md bg-slate-200/90 dark:bg-slate-700/75"
                        style={{ height: `${height}%` }}
                      />
                      <div
                        className="mf-shimmer w-2.5 rounded-t-md bg-slate-300/75 dark:bg-slate-700/50"
                        style={{ height: `${Math.max(24, height - 16)}%` }}
                      />
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3">
                  {SKELETON_BAR_HEIGHTS.map((_, idx) => (
                    <div
                      key={idx}
                      className="mf-shimmer h-2.5 flex-1 rounded bg-slate-200/80 dark:bg-slate-700/60"
                    />
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          {viewMode === 'split' && (
            <Card className="xl:col-span-5">
              <CardHeader>
                <div className="mf-shimmer h-5 w-40 rounded-md bg-slate-200/80 dark:bg-slate-700/70" />
              </CardHeader>
              <CardContent className="space-y-2.5">
                {[0, 1, 2, 3, 4, 5, 6].map((row) => (
                  <div
                    key={row}
                    className="mf-shimmer h-10 w-full rounded-lg bg-slate-100 dark:bg-slate-800/70"
                  />
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

interface ProjectionTableCardProps {
  projection: BalanceProjectionOut;
  compact?: boolean;
  expandedMonths: Record<string, boolean>;
  onToggleMonth: (monthKey: string) => void;
  onToggleExpandAll: () => void;
  allExpanded: boolean;
}

function ProjectionTableCard({
  projection,
  compact = false,
  expandedMonths,
  onToggleMonth,
  onToggleExpandAll,
  allExpanded,
}: ProjectionTableCardProps) {
  const colSpan = compact ? 5 : 6;

  return (
    <Card className="flex flex-col overflow-hidden">
      <CardHeader className="pb-3">
        <div className="min-w-0">
          <CardTitle className={cn(compact && 'text-[15px]')}>
            Detalhamento mensal
          </CardTitle>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Clique em um mês para ver a composição detalhada
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={onToggleExpandAll}
          className="h-7 shrink-0 px-2.5 text-xs text-slate-600 dark:text-slate-300"
        >
          {allExpanded ? 'Recolher' : 'Expandir tudo'}
        </Button>
      </CardHeader>

      <CardContent className="px-0 pb-0 pt-0">
        <div
          className={cn(
            'overflow-x-auto',
            compact && 'max-h-[440px] overflow-y-auto',
          )}
        >
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 border-y border-[var(--border-hairline)] bg-[var(--surface-subcard)] text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              <tr>
                <th className={cn('py-2.5 font-semibold', compact ? 'pl-4 pr-2' : 'pl-5 pr-3')}>
                  Mês
                </th>
                <th className="px-2.5 py-2.5 text-right font-semibold">
                  Receitas
                </th>
                <th className="px-2.5 py-2.5 text-right font-semibold">
                  Despesas
                </th>
                <th className="px-2.5 py-2.5 text-right font-semibold">
                  Resultado
                </th>
                <th
                  className={cn(
                    'py-2.5 text-right font-semibold',
                    compact ? 'pl-2.5 pr-4' : 'px-3',
                  )}
                >
                  Saldo previsto
                </th>
                {!compact && (
                  <th className="py-2.5 pl-3 pr-5 font-semibold">
                    Composição
                  </th>
                )}
              </tr>
            </thead>

            <tbody className="divide-y divide-[var(--border-hairline)]">
              {projection.points.map((point) => {
                const isNegative = point.projected_balance_cents < 0;
                const isCurrent = point.is_current_month;
                const breakdownItems = getMonthBreakdownItems(point);
                const hasBreakdown = breakdownItems.length > 0;
                const isExpanded = Boolean(expandedMonths[point.month]);

                const hasMaterialized =
                  point.materialized_income_cents > 0 ||
                  point.materialized_expense_cents > 0;
                const hasRecurrence =
                  point.virtual_recurrence_income_cents > 0 ||
                  point.virtual_recurrence_expense_cents > 0;
                const hasCards = point.card_invoices_cents > 0;
                const hasBudgets =
                  point.budget_income_cents > 0 ||
                  point.budget_expense_cents > 0;

                return (
                  <React.Fragment key={point.month}>
                    <tr
                      onClick={() => {
                        if (hasBreakdown) {
                          onToggleMonth(point.month);
                        }
                      }}
                      className={cn(
                        'transition-colors',
                        hasBreakdown && 'cursor-pointer',
                        isNegative
                          ? 'bg-red-50/65 hover:bg-red-50/95 dark:bg-red-950/25 dark:hover:bg-red-950/40'
                          : isCurrent
                            ? 'bg-indigo-50/65 hover:bg-indigo-50/95 dark:bg-indigo-950/25 dark:hover:bg-indigo-950/40'
                            : 'hover:bg-[var(--surface-subcard)]/65',
                      )}
                    >
                      <td
                        className={cn(
                          'whitespace-nowrap py-2.5',
                          compact ? 'pl-4 pr-2' : 'pl-5 pr-3',
                        )}
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="flex h-4 w-4 shrink-0 items-center justify-center text-slate-400 dark:text-slate-500">
                            {hasBreakdown ? (
                              isExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )
                            ) : (
                              <span className="h-1 w-1 rounded-full bg-slate-300 dark:bg-slate-600" />
                            )}
                          </span>
                          <span className="font-semibold text-slate-800 dark:text-slate-100">
                            {point.label}
                          </span>
                          {isCurrent && (
                            <span className="rounded-full bg-indigo-500/15 px-1.5 py-0.25 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-400/20 dark:text-indigo-300">
                              Atual
                            </span>
                          )}
                          {isNegative && (
                            <AlertTriangle
                              aria-label="Saldo negativo"
                              className="h-3.5 w-3.5 shrink-0 text-red-500 dark:text-red-400"
                            />
                          )}
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-2.5 py-2.5 text-right">
                        <MoneyValue
                          cents={point.income_cents}
                          size="xs"
                          tone="income"
                        />
                      </td>

                      <td className="whitespace-nowrap px-2.5 py-2.5 text-right">
                        <MoneyValue
                          cents={point.expense_cents}
                          size="xs"
                          tone="expense"
                        />
                      </td>

                      <td className="whitespace-nowrap px-2.5 py-2.5 text-right">
                        <MoneyValue
                          cents={point.net_cents}
                          size="xs"
                          signed
                          tone="auto"
                        />
                      </td>

                      <td
                        className={cn(
                          'whitespace-nowrap py-2.5 text-right',
                          compact ? 'pl-2.5 pr-4' : 'px-3',
                        )}
                      >
                        <MoneyValue
                          cents={point.projected_balance_cents}
                          size="xs"
                          tone="balance"
                          className="font-bold"
                        />
                      </td>

                      {!compact && (
                        <td className="py-2.5 pl-3 pr-5">
                          <div className="flex flex-wrap items-center gap-1">
                            {hasMaterialized && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-slate-200/80 bg-slate-100/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                <Receipt className="h-2.5 w-2.5" />
                                Lançados
                              </span>
                            )}
                            {hasRecurrence && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-blue-200/70 bg-blue-50/80 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 dark:border-blue-500/25 dark:bg-blue-500/15 dark:text-blue-300">
                                <Repeat className="h-2.5 w-2.5" />
                                Fixas
                              </span>
                            )}
                            {hasCards && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-violet-200/70 bg-violet-50/80 px-1.5 py-0.5 text-[10px] font-medium text-violet-700 dark:border-violet-500/25 dark:bg-violet-500/15 dark:text-violet-300">
                                <CreditCard className="h-2.5 w-2.5" />
                                Faturas
                              </span>
                            )}
                            {hasBudgets && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-amber-200/70 bg-amber-50/80 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:border-amber-500/25 dark:bg-amber-500/15 dark:text-amber-300">
                                <PiggyBank className="h-2.5 w-2.5" />
                                Orçamentos
                              </span>
                            )}
                            {!hasBreakdown && (
                              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                                —
                              </span>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>

                    {isExpanded && hasBreakdown && (
                      <tr className="bg-[var(--surface-subcard)]/75">
                        <td
                          colSpan={colSpan}
                          className={cn(
                            'py-2.5',
                            compact ? 'px-4' : 'px-6',
                          )}
                        >
                          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                            {breakdownItems.map((item) => (
                              <div
                                key={item.key}
                                className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] px-2.5 py-1.5 text-[11px]"
                              >
                                <span className="truncate text-[var(--text-secondary)]">
                                  {item.label}
                                </span>
                                <MoneyValue
                                  cents={item.cents}
                                  size="xs"
                                  tone={item.tone}
                                  className="text-[11px]"
                                />
                              </div>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>

            <tfoot className="sticky bottom-0 z-10 border-t-2 border-[var(--border-hairline)] bg-[var(--surface-subcard)] font-semibold">
              <tr>
                <td
                  className={cn(
                    'whitespace-nowrap py-3 text-slate-800 dark:text-slate-100',
                    compact ? 'pl-4 pr-2' : 'pl-5 pr-3',
                  )}
                >
                  Total ({projection.months_count}m)
                </td>
                <td className="whitespace-nowrap px-2.5 py-3 text-right">
                  <MoneyValue
                    cents={projection.total_income_cents}
                    size="xs"
                    tone="income"
                  />
                </td>
                <td className="whitespace-nowrap px-2.5 py-3 text-right">
                  <MoneyValue
                    cents={projection.total_expense_cents}
                    size="xs"
                    tone="expense"
                  />
                </td>
                <td className="whitespace-nowrap px-2.5 py-3 text-right">
                  <MoneyValue
                    cents={projection.total_net_cents}
                    size="xs"
                    signed
                    tone="auto"
                  />
                </td>
                <td
                  className={cn(
                    'whitespace-nowrap py-3 text-right',
                    compact ? 'pl-2.5 pr-4' : 'px-3',
                  )}
                >
                  <div className="flex flex-col items-end">
                    <MoneyValue
                      cents={projection.ending_balance_cents}
                      size="xs"
                      tone="balance"
                      className="font-bold"
                    />
                    <span className="text-[10px] font-normal text-[var(--text-secondary)]">
                      Saldo final
                    </span>
                  </div>
                </td>
                {!compact && <td className="py-3 pl-3 pr-5" />}
              </tr>
            </tfoot>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

export function BalanceProjectionTab({
  year,
  month,
  dateReference,
}: BalanceProjectionTabProps) {
  const { privacyMode, theme } = useAppState();
  const isDark = theme === 'dark';
  const analyticsTheme = getDomainTheme('analytics');

  const [viewMode, setViewMode] = React.useState<ProjectionViewMode>('chart');
  const [months, setMonths] = React.useState<ProjectionHorizon>(12);
  const [includeOpeningBalance, setIncludeOpeningBalance] =
    React.useState<boolean>(true);
  const [includeBudgets, setIncludeBudgets] = React.useState<boolean>(true);
  const [showBalanceLabels, setShowBalanceLabels] =
    React.useState<boolean>(false);
  const [expandedMonths, setExpandedMonths] = React.useState<
    Record<string, boolean>
  >({});

  const projectionQuery = useBalanceProjection({
    year,
    month,
    months,
    include_opening_balance: includeOpeningBalance,
    include_budgets: includeBudgets,
    date_reference: dateReference,
  });

  const projection = projectionQuery.data;

  const chartData = React.useMemo<ProjectionChartRow[]>(() => {
    return (projection?.points ?? []).map((pt) => ({
      ...pt,
      incomeReais: pt.income_cents / 100,
      expenseReais: pt.expense_cents / 100,
      balanceReais: pt.projected_balance_cents / 100,
    }));
  }, [projection?.points]);

  const hasNegativeValues = React.useMemo(() => {
    if (!projection) return false;
    return (
      projection.has_negative_balance ||
      projection.points.some((pt) => pt.projected_balance_cents < 0)
    );
  }, [projection]);

  const negativeMonthsCount = React.useMemo(() => {
    if (!projection) return 0;
    return projection.points.filter((pt) => pt.projected_balance_cents < 0)
      .length;
  }, [projection]);

  const lowestMonthLabel = React.useMemo(
    () =>
      projection
        ? formatYearMonthLabel(
            projection.lowest_balance_month,
            projection.points,
          )
        : null,
    [projection],
  );

  const highestMonthLabel = React.useMemo(
    () =>
      projection
        ? formatYearMonthLabel(
            projection.highest_balance_month,
            projection.points,
          )
        : null,
    [projection],
  );

  const expandableMonthKeys = React.useMemo(() => {
    if (!projection) return [];
    return projection.points
      .filter((pt) => getMonthBreakdownItems(pt).length > 0)
      .map((pt) => pt.month);
  }, [projection]);

  const allExpanded = React.useMemo(() => {
    if (expandableMonthKeys.length === 0) return false;
    return expandableMonthKeys.every((key) => Boolean(expandedMonths[key]));
  }, [expandableMonthKeys, expandedMonths]);

  const handleToggleMonth = React.useCallback((monthKey: string) => {
    setExpandedMonths((prev) => ({
      ...prev,
      [monthKey]: !prev[monthKey],
    }));
  }, []);

  const handleToggleExpandAll = React.useCallback(() => {
    setExpandedMonths((prev) => {
      const shouldExpand = !expandableMonthKeys.every((key) =>
        Boolean(prev[key]),
      );
      if (!shouldExpand) return {};
      const next: Record<string, boolean> = {};
      for (const key of expandableMonthKeys) {
        next[key] = true;
      }
      return next;
    });
  }, [expandableMonthKeys]);

  const lineStroke = isDark ? '#60A5FA' : '#2563EB';
  const negativeDotFill = isDark ? '#F87171' : '#DC2626';
  const barMaxSize = months === 24 ? 14 : months === 12 ? 22 : 34;

  const chartMinWidthClass =
    months === 24
      ? 'min-w-[960px]'
      : months === 12
        ? viewMode === 'split'
          ? 'min-w-[640px]'
          : 'min-w-[680px]'
        : 'min-w-[440px]';

  const renderBalanceDot = React.useCallback(
    (props: CustomBalanceDotProps) => {
      const { cx, cy, payload } = props;
      if (cx === undefined || cy === undefined || !payload) {
        return <g key="empty-dot" />;
      }
      const isNegative = payload.projected_balance_cents < 0;
      return (
        <circle
          key={`dot-${payload.month}`}
          cx={cx}
          cy={cy}
          r={4.5}
          fill={isNegative ? negativeDotFill : lineStroke}
          stroke="#FFFFFF"
          strokeWidth={2}
        />
      );
    },
    [lineStroke, negativeDotFill],
  );

  const renderBalanceActiveDot = React.useCallback(
    (props: CustomBalanceDotProps) => {
      const { cx, cy, payload } = props;
      if (cx === undefined || cy === undefined || !payload) {
        return <g key="empty-active-dot" />;
      }
      const isNegative = payload.projected_balance_cents < 0;
      return (
        <circle
          key={`active-dot-${payload.month}`}
          cx={cx}
          cy={cy}
          r={6}
          fill={isNegative ? negativeDotFill : lineStroke}
          stroke="#FFFFFF"
          strokeWidth={2.5}
        />
      );
    },
    [lineStroke, negativeDotFill],
  );

  const renderBalancePointLabel = React.useCallback(
    (props: CustomPointLabelProps) => {
      const nX = typeof props.x === 'number' ? props.x : Number(props.x);
      const nY = typeof props.y === 'number' ? props.y : Number(props.y);
      const cents =
        typeof props.value === 'number' ? props.value : Number(props.value);
      if (
        !Number.isFinite(nX) ||
        !Number.isFinite(nY) ||
        !Number.isFinite(cents)
      ) {
        return null;
      }

      const textLabel = privacyMode ? '••••' : formatCompactBRL(cents);
      const isNegative = !privacyMode && cents < 0;

      return (
        <text
          x={nX}
          y={nY - 11}
          textAnchor="middle"
          fontSize={10}
          fontWeight={600}
          fill={
            isNegative
              ? isDark
                ? '#FCA5A5'
                : '#DC2626'
              : isDark
                ? '#E2E8F0'
                : '#1E293B'
          }
          stroke={isDark ? '#111827' : '#FFFFFF'}
          strokeWidth={3}
          paintOrder="stroke"
          className="select-none tabular-nums"
        >
          {textLabel}
        </text>
      );
    },
    [isDark, privacyMode],
  );

  const firstPointLabel = projection?.points[0]?.label ?? '';
  const lastPointLabel =
    projection && projection.points.length > 0
      ? projection.points[projection.points.length - 1].label
      : '';

  const chartCard = projection && (
    <Card className="flex flex-col">
      <CardHeader className="flex-wrap gap-3 pb-2">
        <div className="min-w-0">
          <CardTitle>
            Projeção de saldo ({projection.months_count} meses)
          </CardTitle>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {firstPointLabel} até {lastPointLabel} · Receitas, despesas e saldo
            acumulado previsto
          </p>
        </div>

        {/* Inline compact legend */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-[var(--text-secondary)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500 dark:bg-emerald-400" />
            Receitas
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-red-500 dark:bg-red-400" />
            Despesas
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-slate-900"
              style={{ backgroundColor: lineStroke }}
            />
            Saldo previsto
          </span>
          {hasNegativeValues && (
            <span className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400">
              <span
                className="h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-slate-900"
                style={{ backgroundColor: negativeDotFill }}
              />
              Negativo
            </span>
          )}
        </div>
      </CardHeader>

      <CardContent className="pt-2">
        <div className="w-full overflow-x-auto pb-1">
          <div
            className={cn(
              'w-full',
              chartMinWidthClass,
              showBalanceLabels ? 'h-[385px]' : 'h-[360px]',
            )}
          >
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={chartData}
                margin={{
                  top: showBalanceLabels ? 30 : 14,
                  right: 18,
                  left: 4,
                  bottom: 6,
                }}
              >
                <CartesianGrid
                  vertical={false}
                  strokeDasharray="3 4"
                  stroke={
                    isDark
                      ? 'rgba(148, 163, 184, 0.16)'
                      : 'rgba(148, 163, 184, 0.28)'
                  }
                />
                <XAxis
                  dataKey="label"
                  interval={0}
                  axisLine={false}
                  tickLine={false}
                  dy={4}
                  tick={{
                    fontSize: months === 24 ? 10 : 11,
                    fill: isDark ? '#94A3B8' : '#64748B',
                  }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  width={privacyMode ? 72 : 78}
                  tickFormatter={(val: number) =>
                    formatYAxisTick(val, privacyMode)
                  }
                  tick={{
                    fontSize: 11,
                    fill: '#94A3B8',
                  }}
                />
                {hasNegativeValues && (
                  <ReferenceLine
                    y={0}
                    stroke={isDark ? '#F87171' : '#DC2626'}
                    strokeDasharray="4 4"
                    strokeWidth={1.25}
                    strokeOpacity={0.8}
                  />
                )}
                <Tooltip
                  cursor={{
                    fill: isDark
                      ? 'rgba(148, 163, 184, 0.08)'
                      : 'rgba(148, 163, 184, 0.1)',
                  }}
                  content={
                    <ProjectionChartTooltip privacyMode={privacyMode} />
                  }
                />
                <Bar
                  dataKey="incomeReais"
                  name="Receitas"
                  fill={isDark ? '#34D399' : '#10B981'}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={barMaxSize}
                />
                <Bar
                  dataKey="expenseReais"
                  name="Despesas"
                  fill={isDark ? '#F87171' : '#EF4444'}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={barMaxSize}
                />
                <Line
                  type="monotone"
                  dataKey="balanceReais"
                  name="Saldo previsto"
                  stroke={lineStroke}
                  strokeWidth={2.5}
                  dot={renderBalanceDot}
                  activeDot={renderBalanceActiveDot}
                  isAnimationActive={false}
                >
                  {showBalanceLabels && (
                    <LabelList
                      dataKey="projected_balance_cents"
                      position="top"
                      content={renderBalancePointLabel}
                    />
                  )}
                </Line>
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-5">
      {/* Barra de controles desktop limpa */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* Alternância de visualização */}
            <div
              role="group"
              aria-label="Modo de visualização da projeção"
              className="inline-flex gap-0.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)] p-0.5"
            >
              {VIEW_MODE_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const isActive = viewMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setViewMode(opt.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                      isActive
                        ? analyticsTheme.pillActive
                        : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200',
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Seletor de horizonte */}
            <div
              role="group"
              aria-label="Horizonte da projeção"
              className="inline-flex gap-0.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)] p-0.5"
            >
              {HORIZON_OPTIONS.map((opt) => {
                const isActive = months === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setMonths(opt.value)}
                    className={cn(
                      'rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                      isActive
                        ? analyticsTheme.pillActive
                        : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200',
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {projectionQuery.isFetching && !projectionQuery.isLoading && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-300">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-indigo-500 dark:bg-indigo-400" />
                Atualizando...
              </span>
            )}
            {projection && includeBudgets && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subcard)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)]">
                <PiggyBank className="h-3 w-3 shrink-0 text-amber-500" />
                <span>
                  Orçamentos:{' '}
                  <strong className="font-semibold text-slate-700 dark:text-slate-200">
                    {projection.budget_forecast_mode === 'remaining_only'
                      ? 'Somente restante'
                      : 'Total marcado'}
                  </strong>
                </span>
              </span>
            )}
          </div>
        </div>

        {/* Linha de switches */}
        <div className="mt-3.5 flex flex-wrap items-center gap-x-6 gap-y-2.5 border-t border-[var(--border-hairline)] pt-3">
          <label
            htmlFor="projection-include-opening"
            className="flex items-center gap-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer select-none"
          >
            <Switch
              id="projection-include-opening"
              checked={includeOpeningBalance}
              onCheckedChange={setIncludeOpeningBalance}
            />
            <span>Considerar saldo inicial</span>
          </label>

          <label
            htmlFor="projection-include-budgets"
            className="flex items-center gap-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer select-none"
          >
            <Switch
              id="projection-include-budgets"
              checked={includeBudgets}
              onCheckedChange={setIncludeBudgets}
            />
            <span>Incluir orçamentos previstos</span>
          </label>

          <label
            htmlFor="projection-show-labels"
            className={cn(
              'flex items-center gap-2.5 text-xs font-medium cursor-pointer select-none transition-opacity',
              viewMode === 'table'
                ? 'text-slate-400 dark:text-slate-500'
                : 'text-slate-700 dark:text-slate-200',
            )}
          >
            <Switch
              id="projection-show-labels"
              checked={showBalanceLabels}
              onCheckedChange={setShowBalanceLabels}
            />
            <span>Legenda nos pontos</span>
          </label>
        </div>
      </Card>

      {/* Error State */}
      {projectionQuery.isError && (
        <Card className="border-red-200 bg-red-50/50 dark:border-red-900/50 dark:bg-red-950/20">
          <CardContent className="flex flex-wrap items-center justify-between gap-4 py-5">
            <div className="flex items-center gap-3 text-red-700 dark:text-red-300">
              <AlertCircle className="h-5 w-5 shrink-0" />
              <div>
                <p className="text-sm font-semibold">
                  Não foi possível carregar a projeção de saldo
                </p>
                <p className="text-xs opacity-80">
                  {projectionQuery.error instanceof ApiError
                    ? projectionQuery.error.message
                    : 'Verifique a conexão com a API e tente novamente.'}
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => projectionQuery.refetch()}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Tentar novamente
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Loading Shimmer Skeleton */}
      {projectionQuery.isLoading && (
        <ProjectionShimmerSkeleton viewMode={viewMode} />
      )}

      {/* Empty State */}
      {!projectionQuery.isLoading &&
        !projectionQuery.isError &&
        projection &&
        projection.points.length === 0 && (
          <Card>
            <CardContent className="py-8">
              <EmptyState
                domain="analytics"
                icon={<TrendingUp className="h-5 w-5" />}
                title="Sem dados para projeção"
                description="Cadastre lançamentos, recorrências ou orçamentos para visualizar a evolução futura do seu saldo."
              />
            </CardContent>
          </Card>
        )}

      {/* Data Content */}
      {!projectionQuery.isLoading &&
        !projectionQuery.isError &&
        projection &&
        projection.points.length > 0 && (
          <>
            {/* Faixa de 4 KPIs em <SubCard /> sobre Card (Flat Layered) */}
            <Card className="p-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {/* KPI 1: Saldo inicial */}
                <SubCard className="flex flex-col justify-between gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      Saldo inicial
                    </span>
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-500/12 text-blue-600 dark:bg-blue-400/15 dark:text-blue-300">
                      <Wallet className="h-3.5 w-3.5" />
                    </span>
                  </div>

                  <div>
                    <MoneyValue
                      cents={projection.opening_balance_cents}
                      size="lg"
                      tone={
                        projection.include_opening_balance ? 'balance' : 'muted'
                      }
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                    {!projection.include_opening_balance ? (
                      <>
                        <Badge
                          variant="secondary"
                          className="px-1.5 py-0 text-[10px]"
                        >
                          Desconsiderado
                        </Badge>
                        <span>
                          Real:{' '}
                          <MoneyValue
                            cents={projection.actual_opening_balance_cents}
                            size="xs"
                            tone="muted"
                            className="text-[11px]"
                          />
                        </span>
                      </>
                    ) : (
                      <span>Consolidado antes de {firstPointLabel}</span>
                    )}
                  </div>
                </SubCard>

                {/* KPI 2: Saldo final */}
                <SubCard className="flex flex-col justify-between gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      Saldo final ({projection.months_count}m)
                    </span>
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-500/12 text-indigo-600 dark:bg-indigo-400/15 dark:text-indigo-300">
                      {projection.ending_balance_cents >=
                      projection.opening_balance_cents ? (
                        <TrendingUp className="h-3.5 w-3.5" />
                      ) : (
                        <TrendingDown className="h-3.5 w-3.5" />
                      )}
                    </span>
                  </div>

                  <div>
                    <MoneyValue
                      cents={projection.ending_balance_cents}
                      size="lg"
                      tone="balance"
                    />
                  </div>

                  <p className="truncate text-[11px] text-[var(--text-secondary)]">
                    Ao final de {lastPointLabel}
                    {highestMonthLabel ? ` · Pico em ${highestMonthLabel}` : ''}
                  </p>
                </SubCard>

                {/* KPI 3: Menor saldo previsto */}
                <SubCard
                  className={cn(
                    'flex flex-col justify-between gap-2 transition-colors',
                    projection.has_negative_balance &&
                      'border-amber-300/80 bg-amber-50/75 dark:border-red-500/35 dark:bg-red-950/25',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          'text-xs font-medium',
                          projection.has_negative_balance
                            ? 'text-amber-900 dark:text-red-200'
                            : 'text-[var(--text-secondary)]',
                        )}
                      >
                        Menor saldo previsto
                      </span>
                    </div>
                    <span
                      className={cn(
                        'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                        projection.has_negative_balance
                          ? 'bg-red-500/15 text-red-600 dark:bg-red-500/20 dark:text-red-300'
                          : 'bg-slate-500/12 text-slate-600 dark:bg-slate-400/15 dark:text-slate-300',
                      )}
                    >
                      {projection.has_negative_balance ? (
                        <AlertTriangle className="h-3.5 w-3.5" />
                      ) : (
                        <TrendingDown className="h-3.5 w-3.5" />
                      )}
                    </span>
                  </div>

                  <div>
                    <MoneyValue
                      cents={projection.lowest_balance_cents}
                      size="lg"
                      tone="balance"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span
                      className={cn(
                        projection.has_negative_balance
                          ? 'font-medium text-amber-800 dark:text-red-200/90'
                          : 'text-[var(--text-secondary)]',
                      )}
                    >
                      {lowestMonthLabel ? `Em ${lowestMonthLabel}` : 'No período'}
                    </span>
                    {projection.has_negative_balance && (
                      <Badge
                        variant="destructive"
                        className="px-1.5 py-0 text-[10px]"
                      >
                        Negativo
                      </Badge>
                    )}
                  </div>
                </SubCard>

                {/* KPI 4: Resultado acumulado */}
                <SubCard className="flex flex-col justify-between gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      Resultado acumulado
                    </span>
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/12 text-emerald-600 dark:bg-emerald-400/15 dark:text-emerald-300">
                      <Scale className="h-3.5 w-3.5" />
                    </span>
                  </div>

                  <div>
                    <MoneyValue
                      cents={projection.total_net_cents}
                      size="lg"
                      signed
                      tone="auto"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--text-secondary)]">
                    <span className="inline-flex items-center gap-0.5">
                      <ArrowUpRight className="h-3 w-3 text-emerald-500" />
                      <MoneyValue
                        cents={projection.total_income_cents}
                        size="xs"
                        tone="income"
                        className="text-[11px]"
                      />
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      <ArrowDownRight className="h-3 w-3 text-red-500" />
                      <MoneyValue
                        cents={projection.total_expense_cents}
                        size="xs"
                        tone="expense"
                        className="text-[11px]"
                      />
                    </span>
                  </div>
                </SubCard>
              </div>
            </Card>

            {/* Banner discreto de alerta para saldo negativo */}
            {projection.has_negative_balance && (
              <div
                role="status"
                className="flex flex-wrap items-center gap-2.5 rounded-xl border border-amber-300/80 bg-amber-50/85 px-4 py-2.5 text-xs text-amber-950 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <p className="leading-relaxed">
                  <strong className="font-semibold">Atenção:</strong> o saldo
                  projetado fica negativo{' '}
                  {negativeMonthsCount === 1
                    ? 'em 1 mês do período'
                    : `em ${negativeMonthsCount} meses do período`}{' '}
                  (menor valor previsto de{' '}
                  <MoneyValue
                    cents={projection.lowest_balance_cents}
                    size="xs"
                    tone="balance"
                    className="font-semibold"
                  />
                  {lowestMonthLabel ? ` em ${lowestMonthLabel}` : ''}).
                </p>
              </div>
            )}

            {/* Conteúdo principal: Gráfico | Tabela | Lado a lado */}
            {viewMode === 'chart' && chartCard}

            {viewMode === 'table' && (
              <ProjectionTableCard
                projection={projection}
                compact={false}
                expandedMonths={expandedMonths}
                onToggleMonth={handleToggleMonth}
                onToggleExpandAll={handleToggleExpandAll}
                allExpanded={allExpanded}
              />
            )}

            {viewMode === 'split' && (
              <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
                <div className="xl:col-span-7">{chartCard}</div>
                <div className="xl:col-span-5">
                  <ProjectionTableCard
                    projection={projection}
                    compact={true}
                    expandedMonths={expandedMonths}
                    onToggleMonth={handleToggleMonth}
                    onToggleExpandAll={handleToggleExpandAll}
                    allExpanded={allExpanded}
                  />
                </div>
              </div>
            )}
          </>
        )}
    </div>
  );
}
