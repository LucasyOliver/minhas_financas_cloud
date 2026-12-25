import * as React from 'react';
import {
  AlertCircle,
  Calendar,
  LayoutGrid,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';

import { AccountsSummaryCard } from '@/components/dashboard/AccountsSummaryCard';
import { BalanceBreakdownDialog } from '@/components/dashboard/BalanceBreakdownDialog';
import { BalanceConfigDrawer } from '@/components/dashboard/BalanceConfigDrawer';
import { BalanceTimelineCard } from '@/components/dashboard/BalanceTimelineCard';
import { BudgetsSummaryCard } from '@/components/dashboard/BudgetsSummaryCard';
import { CardsTotalsCard } from '@/components/dashboard/CardsTotalsCard';
import { CashFlowCard } from '@/components/dashboard/CashFlowCard';
import { CategoryRankingCard } from '@/components/dashboard/CategoryRankingCard';
import { DashboardCustomizeDrawer } from '@/components/dashboard/DashboardCustomizeDrawer';
import { ExpenseInsightsCard } from '@/components/dashboard/ExpenseInsightsCard';
import { GoalsSummaryCard } from '@/components/dashboard/GoalsSummaryCard';
import { MonthlySavingsGaugeCard } from '@/components/dashboard/MonthlySavingsGaugeCard';
import { OverviewKpisRow } from '@/components/dashboard/OverviewKpisRow';
import { RecurrenceDonutCard } from '@/components/dashboard/RecurrenceDonutCard';
import { EmptyState } from '@/components/shared/EmptyState';
import { PageHeaderAccent } from '@/components/shared/PageHeaderAccent';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label, Switch } from '@/components/ui/form-controls';
import { useProfiles } from '@/hooks/useProfiles';
import { useDashboard } from '@/hooks/useReports';
import { MONTH_NAMES_PT } from '@/lib/currency';
import {
  type DashboardWidgetId,
  getWidgetSpanClass,
  resolveDashboardLayout,
} from '@/lib/dashboardWidgets';
import { getDomainTheme } from '@/lib/domainTheme';
import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';
import type { DateReference } from '@/types/budgets';
import { ApiError } from '@/types/common';
import { DEFAULT_BALANCE_CONFIG } from '@/types/profiles';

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
    <div className="flex flex-col gap-5">
      {/* Hero Banner Skeleton */}
      <Card className="p-5">
        <div className="grid grid-cols-1 items-center gap-5 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-6">
            <div className="space-y-2">
              <SkeletonBlock className="h-3.5 w-24" />
              <SkeletonBlock className="h-8 w-48" />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <SkeletonBlock className="h-14 w-full rounded-xl" />
              <SkeletonBlock className="h-14 w-full rounded-xl" />
            </div>
            <div className="flex gap-2">
              <SkeletonBlock className="h-8 w-28 rounded-lg" />
              <SkeletonBlock className="h-8 w-24 rounded-lg" />
              <SkeletonBlock className="h-8 w-20 rounded-lg" />
            </div>
          </div>
          <div className="lg:col-span-6">
            <SkeletonBlock className="h-40 w-full rounded-xl" />
          </div>
        </div>
      </Card>

      {/* Grid 12 colunas modular */}
      <div className="grid grid-cols-12 gap-5">
        {/* Visão geral KPIs (6 cards) */}
        <div className="col-span-12 space-y-3">
          <SkeletonBlock className="h-4 w-24" />
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            {[0, 1, 2, 3, 4, 5].map((idx) => (
              <Card key={idx} className="space-y-2.5 p-3.5">
                <div className="flex items-center gap-2.5">
                  <SkeletonBlock className="h-8 w-8 rounded-full" />
                  <SkeletonBlock className="h-3 w-20" />
                </div>
                <SkeletonBlock className="h-5 w-24" />
                <SkeletonBlock className="h-4 w-28 rounded-full" />
              </Card>
            ))}
          </div>
        </div>

        {/* Fluxo de caixa (7) + Economia mensal (5) */}
        <div className="col-span-12 lg:col-span-6 xl:col-span-7">
          <Card>
            <CardContent className="space-y-3 p-5">
              <SkeletonBlock className="h-5 w-36" />
              <SkeletonBlock className="h-48 w-full rounded-xl" />
              <SkeletonBlock className="h-20 w-full rounded-xl" />
            </CardContent>
          </Card>
        </div>

        <div className="col-span-12 lg:col-span-6 xl:col-span-5">
          <Card>
            <CardContent className="space-y-4 p-5">
              <SkeletonBlock className="h-5 w-36" />
              <SkeletonBlock className="mx-auto h-32 w-56 rounded-t-full" />
              <SkeletonBlock className="h-20 w-full rounded-xl" />
            </CardContent>
          </Card>
        </div>

        {/* Ranking categorias (7) + Recorrência (5) */}
        <div className="col-span-12 lg:col-span-6 xl:col-span-7">
          <Card>
            <CardContent className="space-y-4 p-5">
              <SkeletonBlock className="h-5 w-36" />
              <div className="space-y-3">
                <SkeletonBlock className="h-5 w-full" />
                <SkeletonBlock className="h-5 w-4/5" />
                <SkeletonBlock className="h-5 w-3/4" />
                <SkeletonBlock className="h-5 w-1/2" />
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="col-span-12 lg:col-span-6 xl:col-span-5">
          <Card>
            <CardContent className="space-y-4 p-5">
              <SkeletonBlock className="h-5 w-44" />
              <SkeletonBlock className="mx-auto h-40 w-40 rounded-full" />
              <SkeletonBlock className="h-24 w-full rounded-xl" />
            </CardContent>
          </Card>
        </div>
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
  const location = useLocation();
  const navigate = useNavigate();
  const { year, month, activeProfileId } = useAppState();
  const { data: profiles = [] } = useProfiles(false);

  const [dateReference, setDateReference] =
    React.useState<DateReference>('due');
  const [includePending, setIncludePending] = React.useState<boolean>(true);
  const [breakdownOpen, setBreakdownOpen] = React.useState<boolean>(false);
  const [configOpen, setConfigOpen] = React.useState<boolean>(false);
  const [customizeOpen, setCustomizeOpen] = React.useState<boolean>(false);

  // Suporte a abertura direta via CommandPalette (?breakdown=1, ?balanceConfig=1, ?customize=1)
  React.useEffect(() => {
    const params = new URLSearchParams(location.search);
    const wantsBreakdown = params.get('breakdown') === '1';
    const wantsConfig = params.get('balanceConfig') === '1';
    const wantsCustomize = params.get('customize') === '1';

    if (!wantsBreakdown && !wantsConfig && !wantsCustomize) return;

    if (wantsBreakdown) {
      setConfigOpen(false);
      setCustomizeOpen(false);
      setBreakdownOpen(true);
      params.delete('breakdown');
    }
    if (wantsConfig) {
      setBreakdownOpen(false);
      setCustomizeOpen(false);
      setConfigOpen(true);
      params.delete('balanceConfig');
    }
    if (wantsCustomize) {
      setBreakdownOpen(false);
      setConfigOpen(false);
      setCustomizeOpen(true);
      params.delete('customize');
    }

    const nextSearch = params.toString();
    navigate(
      nextSearch ? `${location.pathname}?${nextSearch}` : location.pathname,
      { replace: true },
    );
  }, [location.pathname, location.search, navigate]);

  const activeProfile = React.useMemo(() => {
    if (profiles.length === 0) return null;
    if (activeProfileId !== null) {
      const found = profiles.find((p) => p.id === activeProfileId);
      if (found) return found;
    }
    return profiles.find((p) => p.is_default) ?? profiles[0];
  }, [activeProfileId, profiles]);

  const resolvedLayout = React.useMemo(
    () => resolveDashboardLayout(activeProfile?.preferences?.dashboard_layout),
    [activeProfile?.preferences?.dashboard_layout],
  );

  const enabledWidgets = React.useMemo(
    () => resolvedLayout.widgets.filter((w) => w.enabled),
    [resolvedLayout.widgets],
  );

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
  const resolvedBalanceConfig = data?.balance_config ?? DEFAULT_BALANCE_CONFIG;

  const renderWidget = (widgetId: DashboardWidgetId) => {
    if (!data) return null;
    switch (widgetId) {
      case 'overview_kpis':
        return (
          <OverviewKpisRow
            kpis={data.kpis}
            savingsSummary={data.savings_summary}
            mode={resolvedLayout.overview_kpis_mode}
          />
        );
      case 'cash_flow':
        return <CashFlowCard data={data.cash_flow} year={year} month={month} />;
      case 'monthly_savings':
        return <MonthlySavingsGaugeCard data={data.savings_summary} />;
      case 'category_ranking':
        return (
          <CategoryRankingCard
            items={data.category_ranking}
            totalCents={data.category_ranking_total_cents}
            year={year}
            month={month}
            dateReference={dateReference}
            includePending={includePending}
          />
        );
      case 'recurrence_donut':
        return <RecurrenceDonutCard data={data.expenses_by_recurrence} />;
      case 'cards_totals':
        return <CardsTotalsCard data={data.cards_totals} />;
      case 'accounts_summary':
        return (
          <AccountsSummaryCard
            accounts={data.accounts}
            totals={data.accounts_totals}
          />
        );
      case 'budgets_summary':
        return (
          <BudgetsSummaryCard
            budgets={data.budgets}
            todayMarkerPercent={data.today_marker_percent}
          />
        );
      case 'goals_summary':
        return <GoalsSummaryCard summary={data.goals_summary} />;
      case 'expense_insights':
        return <ExpenseInsightsCard data={data.expense_insights} />;
      case 'ai_assistant_preview':
        return <AiAssistantPlaceholderCard />;
      default:
        return null;
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-5">
      {/* Barra superior discreta com controles de referência, previsto e configuração do resumo */}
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

          {/* Botão discreto Configurar resumo */}
          <button
            type="button"
            onClick={() => setCustomizeOpen(true)}
            className="inline-flex h-[34px] items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
          >
            <LayoutGrid className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <span>Configurar resumo</span>
          </button>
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
            'flex flex-col gap-5 transition-opacity',
            isFetching && 'opacity-85',
          )}
        >
          {/* Hero Banner Horizontal com Sparkline Integrado */}
          <BalanceTimelineCard
            timeline={data.balance_timeline}
            transfersSummary={data.transfers_summary}
            balanceSparkline={data.balance_sparkline}
            heroIncomeCents={data.hero_income_cents}
            heroExpenseCents={data.hero_expense_cents}
            balanceConfig={resolvedBalanceConfig}
            onOpenBreakdown={() => setBreakdownOpen(true)}
            onOpenConfig={() => setConfigOpen(true)}
          />

          {/* Grid modular 12 colunas respeitando ordem, visibilidade e largura */}
          {enabledWidgets.length === 0 ? (
            <Card>
              <EmptyState
                domain="dashboard"
                icon={<LayoutGrid className="h-5 w-5" />}
                title="Nenhum bloco visível no resumo"
                description="Todos os blocos do Dashboard estão ocultos no momento. Personalize o resumo para reativar os indicadores que deseja acompanhar."
                actionLabel="Configurar resumo"
                onAction={() => setCustomizeOpen(true)}
              />
            </Card>
          ) : (
            <div className="grid grid-cols-12 gap-5">
              {enabledWidgets.map((widget) => (
                <div
                  key={widget.id}
                  className={cn(
                    getWidgetSpanClass(widget.span),
                    widget.id === 'ai_assistant_preview' && 'self-start',
                  )}
                >
                  {renderWidget(widget.id)}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modal de Detalhamento do Saldo */}
      <BalanceBreakdownDialog
        open={breakdownOpen}
        onOpenChange={setBreakdownOpen}
        year={year}
        month={month}
        dateReference={dateReference}
        includePending={includePending}
        onOpenConfig={() => setConfigOpen(true)}
      />

      {/* Drawer de Configuração do Saldo e Sparkline */}
      <BalanceConfigDrawer
        open={configOpen}
        onOpenChange={setConfigOpen}
        balanceConfig={resolvedBalanceConfig}
      />

      {/* Drawer de Configuração Modular do Resumo */}
      <DashboardCustomizeDrawer
        open={customizeOpen}
        onOpenChange={setCustomizeOpen}
        layout={resolvedLayout}
      />
    </div>
  );
}
