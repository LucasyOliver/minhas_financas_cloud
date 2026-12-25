import * as React from 'react';
import { AlertCircle, Calendar, RefreshCw, Sparkles } from 'lucide-react';

import { AccountsSummaryCard } from '@/components/dashboard/AccountsSummaryCard';
import { BalanceTimelineCard } from '@/components/dashboard/BalanceTimelineCard';
import { BudgetsSummaryCard } from '@/components/dashboard/BudgetsSummaryCard';
import { CashFlowCard } from '@/components/dashboard/CashFlowCard';
import { CategoryRankingCard } from '@/components/dashboard/CategoryRankingCard';
import { OverviewKpisRow } from '@/components/dashboard/OverviewKpisRow';
import { RecurrenceDonutCard } from '@/components/dashboard/RecurrenceDonutCard';
import { PageHeaderAccent } from '@/components/shared/PageHeaderAccent';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label, Switch } from '@/components/ui/form-controls';
import { useDashboard } from '@/hooks/useReports';
import { MONTH_NAMES_PT } from '@/lib/currency';
import { getDomainTheme } from '@/lib/domainTheme';
import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';
import type { DateReference } from '@/types/budgets';
import { ApiError } from '@/types/common';

const DATE_REFERENCE_OPTIONS: Array<{ value: DateReference; label: string }> = [
  { value: 'due', label: 'Vencimento' },
  { value: 'transaction', label: 'Lançamento' },
  { value: 'effective', label: 'Efetivação' },
];

function SkeletonBlock({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'animate-pulse rounded-lg bg-slate-200/80 dark:bg-slate-800',
        className,
      )}
    />
  );
}

function DashboardSkeleton() {
  return (
    <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
      {/* Coluna Principal */}
      <div className="flex flex-col gap-5 xl:col-span-8">
        <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
          <Card className="md:col-span-4">
            <CardContent className="space-y-6 p-5">
              <div className="flex items-center gap-3">
                <SkeletonBlock className="h-6 w-6 rounded-full" />
                <div className="space-y-1.5 flex-1">
                  <SkeletonBlock className="h-4 w-28" />
                  <SkeletonBlock className="h-3 w-14" />
                </div>
              </div>
              <div className="flex items-center gap-3">
                <SkeletonBlock className="h-7 w-7 rounded-full" />
                <div className="space-y-1.5 flex-1">
                  <SkeletonBlock className="h-6 w-36" />
                  <SkeletonBlock className="h-3 w-20" />
                </div>
              </div>
              <div className="flex items-center gap-3">
                <SkeletonBlock className="h-6 w-6 rounded-full" />
                <div className="space-y-1.5 flex-1">
                  <SkeletonBlock className="h-4 w-28" />
                  <SkeletonBlock className="h-3 w-16" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="md:col-span-8">
            <CardContent className="space-y-4 p-5">
              <div className="flex items-center justify-between">
                <SkeletonBlock className="h-5 w-36" />
                <SkeletonBlock className="h-6 w-14" />
              </div>
              <div className="space-y-3 pt-1">
                <SkeletonBlock className="h-5 w-full" />
                <SkeletonBlock className="h-5 w-4/5" />
                <SkeletonBlock className="h-5 w-3/4" />
                <SkeletonBlock className="h-5 w-1/3" />
                <SkeletonBlock className="h-5 w-1/5" />
              </div>
              <SkeletonBlock className="mx-auto h-3 w-72" />
            </CardContent>
          </Card>
        </div>

        {/* Visão geral KPIs */}
        <div className="space-y-3">
          <SkeletonBlock className="h-4 w-24" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((idx) => (
              <Card key={idx} className="space-y-3 p-4">
                <div className="flex items-center gap-3">
                  <SkeletonBlock className="h-10 w-10 rounded-full" />
                  <div className="space-y-1.5 flex-1">
                    <SkeletonBlock className="h-4 w-24" />
                    <SkeletonBlock className="h-3 w-20" />
                  </div>
                </div>
                <SkeletonBlock className="h-5 w-32 rounded-full" />
              </Card>
            ))}
          </div>
        </div>

        {/* Contas */}
        <Card>
          <CardContent className="space-y-4 p-5">
            <div className="flex items-center justify-between">
              <SkeletonBlock className="h-5 w-20" />
              <SkeletonBlock className="h-6 w-8" />
            </div>
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <SkeletonBlock className="h-8 w-8 rounded-full" />
                  <SkeletonBlock className="h-4 w-32" />
                </div>
                <SkeletonBlock className="h-4 w-20" />
                <SkeletonBlock className="h-4 w-20" />
                <SkeletonBlock className="h-4 w-20" />
                <SkeletonBlock className="h-4 w-20" />
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Coluna Direita */}
      <div className="flex flex-col gap-5 xl:col-span-4">
        <Card className="px-4 py-3.5">
          <div className="flex items-center justify-between gap-3">
            <SkeletonBlock className="h-4 w-48" />
            <SkeletonBlock className="h-5 w-24 rounded-full" />
          </div>
        </Card>

        <Card>
          <CardContent className="space-y-4 p-5">
            <SkeletonBlock className="h-5 w-44" />
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="flex items-center gap-3">
                <SkeletonBlock className="h-9 w-9 rounded-full" />
                <div className="space-y-2 flex-1">
                  <div className="flex justify-between">
                    <SkeletonBlock className="h-3.5 w-24" />
                    <SkeletonBlock className="h-3.5 w-16" />
                  </div>
                  <SkeletonBlock className="h-2.5 w-full rounded-full" />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-4 p-5">
            <SkeletonBlock className="h-5 w-44" />
            <SkeletonBlock className="mx-auto h-40 w-40 rounded-full" />
            <div className="space-y-2">
              <SkeletonBlock className="h-9 w-full rounded-lg" />
              <SkeletonBlock className="h-9 w-full rounded-lg" />
              <SkeletonBlock className="h-9 w-full rounded-lg" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-3 p-5">
            <SkeletonBlock className="h-5 w-32" />
            <SkeletonBlock className="h-44 w-full rounded-xl" />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function AiAssistantPlaceholderCard() {
  return (
    <Card
      aria-disabled="true"
      title="Assistente IA planejado para a Fase 2"
      className="flex cursor-not-allowed select-none items-center justify-between gap-3 px-4 py-3.5 opacity-90"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-blue-500/15 via-violet-500/15 to-amber-400/20 text-blue-600 dark:from-blue-500/25 dark:via-violet-500/25 dark:to-amber-400/25 dark:text-blue-400">
          <Sparkles className="h-4 w-4" />
        </span>
        <span className="truncate text-sm font-medium text-slate-500 dark:text-slate-400">
          Como posso ajudar você hoje?
        </span>
      </div>
      <Badge variant="secondary" className="shrink-0 text-[11px]">
        Em breve — Fase 2
      </Badge>
    </Card>
  );
}

export function DashboardPage() {
  const { year, month } = useAppState();
  const [dateReference, setDateReference] =
    React.useState<DateReference>('due');
  const [includePending, setIncludePending] = React.useState<boolean>(true);

  const { data, isLoading, isFetching, isError, error, refetch } = useDashboard(
    {
      year,
      month,
      date_reference: dateReference,
      include_pending: includePending,
    },
  );

  const monthLabel = `${MONTH_NAMES_PT[month - 1] ?? ''} de ${year}`;
  const dashboardTheme = getDomainTheme('dashboard');

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-5">
      {/* Barra superior discreta com controles de referência e previsto */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <PageHeaderAccent domain="dashboard" />
          <div className="flex items-center gap-2">
            <h1 className="text-base font-semibold tracking-tight text-slate-800 dark:text-slate-100">
              Dashboard
            </h1>
            <span className="text-xs text-slate-400 dark:text-slate-500">·</span>
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              {monthLabel}
            </span>
            {isFetching && !isLoading && (
              <RefreshCw
                className="h-3.5 w-3.5 animate-spin text-slate-400 dark:text-slate-500"
                aria-label="Atualizando dados"
              />
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Seletor discreto de Data de Referência */}
          <div
            role="group"
            aria-label="Data de referência"
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] p-1"
          >
            <span className="hidden items-center gap-1 pl-2 pr-1 text-[11px] font-medium text-slate-400 sm:inline-flex dark:text-slate-500">
              <Calendar className="h-3.5 w-3.5" />
              Ref.:
            </span>
            {DATE_REFERENCE_OPTIONS.map((opt) => {
              const active = dateReference === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setDateReference(opt.value)}
                  className={cn(
                    'rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                    active
                      ? dashboardTheme.pillActive
                      : 'border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100',
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Toggle Considerar previsto */}
          <div className="flex items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3 py-1.5">
            <Switch
              id="dashboard-include-pending"
              checked={includePending}
              onCheckedChange={setIncludePending}
            />
            <Label
              htmlFor="dashboard-include-pending"
              className="cursor-pointer select-none text-xs text-slate-600 dark:text-slate-300"
            >
              Considerar previsto
            </Label>
          </div>
        </div>
      </div>

      {/* Conteúdo principal */}
      {isLoading ? (
        <DashboardSkeleton />
      ) : isError || !data ? (
        <Card className="p-8">
          <div className="flex flex-col items-center justify-center gap-3 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400">
              <AlertCircle className="h-5 w-5" />
            </span>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Não foi possível carregar o Dashboard
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {error instanceof ApiError
                  ? error.message
                  : 'Verifique a conexão com o servidor local e tente novamente.'}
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
        </Card>
      ) : (
        <div
          className={cn(
            'grid grid-cols-1 items-start gap-5 transition-opacity xl:grid-cols-12',
            isFetching && 'opacity-85',
          )}
        >
          {/* Coluna Principal (8/12) */}
          <div className="flex flex-col gap-5 xl:col-span-8">
            {/* Linha superior: Timeline de Saldo + Ranking de Categorias */}
            <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
              <div className="md:col-span-4">
                <BalanceTimelineCard
                  timeline={data.balance_timeline}
                  transfersSummary={data.transfers_summary}
                />
              </div>
              <div className="md:col-span-8">
                <CategoryRankingCard
                  items={data.category_ranking}
                  totalCents={data.category_ranking_total_cents}
                  year={year}
                  month={month}
                  dateReference={dateReference}
                  includePending={includePending}
                />
              </div>
            </div>

            {/* Seção Visão Geral (4 KPIs) */}
            <OverviewKpisRow kpis={data.kpis} />

            {/* Tabela Resumo de Contas */}
            <AccountsSummaryCard
              accounts={data.accounts}
              totals={data.accounts_totals}
            />
          </div>

          {/* Coluna Direita (4/12) */}
          <div className="flex flex-col gap-5 xl:col-span-4">
            <AiAssistantPlaceholderCard />

            <BudgetsSummaryCard
              budgets={data.budgets}
              todayMarkerPercent={data.today_marker_percent}
            />

            <RecurrenceDonutCard data={data.expenses_by_recurrence} />

            <CashFlowCard data={data.cash_flow} />
          </div>
        </div>
      )}
    </div>
  );
}
