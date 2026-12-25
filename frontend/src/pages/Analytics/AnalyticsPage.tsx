import * as React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowLeftRight,
  BarChart3,
  Calendar,
  ChevronDown,
  ExternalLink,
  FileText,
  Layers,
  PiggyBank,
  RotateCcw,
  Tag,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { EmptyState } from '@/components/shared/EmptyState';
import { formatMoneyMasked, MoneyValue } from '@/components/shared/MoneyValue';
import { PageHeaderAccent } from '@/components/shared/PageHeaderAccent';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/form-controls';
import { useAnalyticsOverview, useCategoryEvolution } from '@/hooks/useReports';
import { MONTH_NAMES_PT } from '@/lib/currency';
import { type DomainKey, getDomainTheme } from '@/lib/domainTheme';
import { cn } from '@/lib/utils';
import { CategoryIcon } from '@/pages/Categories/CategoryFormDialog';
import { useAppState } from '@/stores/appStore';
import type { DateReference } from '@/types/budgets';
import { ApiError } from '@/types/common';
import type {
  AnalyticsTab,
  CategoryRankItemOut,
  EvolutionGranularity,
  ReportFilterIn,
} from '@/types/reports';
import type { RecurrenceType } from '@/types/transactions';

import { BalanceProjectionTab } from './BalanceProjectionTab';
import {
  CategoryExpenseTreemap,
  type CategoryTreemapItem,
} from './CategoryExpenseTreemap';
import { formatPercentBR } from './formatPercent';
import { RecurrenceWaffleChart } from './RecurrenceWaffleChart';

type AnalyticsPageTab = AnalyticsTab | 'projection';

function parseAnalyticsTabParam(raw: string | null): AnalyticsPageTab {
  switch (raw) {
    case 'expense':
    case 'expenses':
      return 'expense';
    case 'income':
      return 'income';
    case 'other':
      return 'other';
    case 'projection':
      return 'projection';
    default:
      return 'expense';
  }
}

const FALLBACK_COLORS = [
  '#0EA5E9',
  '#EF4444',
  '#F59E0B',
  '#14B8A6',
  '#6366F1',
  '#8B5CF6',
  '#EC4899',
  '#10B981',
  '#F97316',
  '#64748B',
];

const DATE_REFERENCE_OPTIONS: { value: DateReference; label: string }[] = [
  { value: 'due', label: 'Vencimento' },
  { value: 'transaction', label: 'Lançamento' },
  { value: 'effective', label: 'Efetivação' },
];

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function getMonthDateBounds(year: number, month: number): { start: string; end: string } {
  const lastDay = new Date(year, month, 0).getDate();
  return {
    start: `${year}-${pad2(month)}-01`,
    end: `${year}-${pad2(month)}-${pad2(lastDay)}`,
  };
}

function formatCompactReais(reais: number): string {
  const abs = Math.abs(reais);
  const sign = reais < 0 ? '-' : '';
  if (abs >= 1_000_000) {
    const num = (abs / 1_000_000).toFixed(1).replace(/\.0$/, '').replace('.', ',');
    return `${sign}${num} mi`;
  }
  if (abs >= 1_000) {
    const num = (abs / 1_000).toFixed(1).replace(/\.0$/, '').replace('.', ',');
    return `${sign}${num} mil`;
  }
  return `${sign}${Math.round(abs)}`;
}

function withAlpha(hex: string, alphaHex: string): string {
  if (/^#[0-9A-Fa-f]{6}$/.test(hex)) {
    return `${hex}${alphaHex}`;
  }
  return hex;
}

interface CustomPieLabelProps {
  cx?: number | string;
  cy?: number | string;
  midAngle?: number;
  innerRadius?: number | string;
  outerRadius?: number | string;
  percent?: number;
  sharePercent?: number;
  payload?: { sharePercent?: number };
  hidePercent?: boolean;
}

function renderDonutSliceLabel({
  cx = 0,
  cy = 0,
  midAngle = 0,
  innerRadius = 0,
  outerRadius = 0,
  percent = 0,
  sharePercent,
  payload,
  hidePercent = false,
}: CustomPieLabelProps) {
  const effectivePercent =
    typeof sharePercent === 'number'
      ? sharePercent
      : typeof payload?.sharePercent === 'number'
        ? payload.sharePercent
        : percent * 100;

  if (effectivePercent < 6) return null;
  const radian = Math.PI / 180;
  const nCx = Number(cx);
  const nCy = Number(cy);
  const nInner = Number(innerRadius);
  const nOuter = Number(outerRadius);
  const radius = nInner + (nOuter - nInner) * 0.52;
  const x = nCx + radius * Math.cos(-midAngle * radian);
  const y = nCy + radius * Math.sin(-midAngle * radian);
  return (
    <text
      x={x}
      y={y}
      fill="#ffffff"
      textAnchor="middle"
      dominantBaseline="central"
      className="text-[11px] font-semibold"
    >
      {hidePercent ? '••%' : formatPercentBR(effectivePercent)}
    </text>
  );
}

function LoadingCardSkeleton({ height = 'h-[360px]' }: { height?: string }) {
  return (
    <Card className={cn('animate-pulse', height)}>
      <CardHeader>
        <div className="h-5 w-40 rounded-md bg-slate-200 dark:bg-slate-800" />
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="h-48 w-full rounded-xl bg-slate-100 dark:bg-slate-800/70" />
        <div className="h-4 w-2/3 rounded bg-slate-100 dark:bg-slate-800/70" />
      </CardContent>
    </Card>
  );
}

export function AnalyticsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { year, month, privacyMode, showPercentagesInPrivacy } = useAppState();
  const hidePercent = privacyMode && !showPercentagesInPrivacy;

  const activeTab = React.useMemo<AnalyticsPageTab>(
    () => parseAnalyticsTabParam(searchParams.get('tab')),
    [searchParams],
  );
  const urlCategoryId = React.useMemo<number | null>(() => {
    const raw =
      searchParams.get('categoryId') ?? searchParams.get('category_id');
    if (!raw || !/^\d+$/.test(raw)) return null;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }, [searchParams]);

  const handleSelectTab = React.useCallback(
    (nextTab: AnalyticsPageTab) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('tab', nextTab === 'expense' ? 'expenses' : nextTab);
          next.delete('categoryId');
          next.delete('category_id');
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const [dateReference, setDateReference] = React.useState<DateReference>('due');
  const [includePending, setIncludePending] = React.useState<boolean>(true);
  const [selectedCategoryId, setSelectedCategoryId] = React.useState<number | null>(() =>
    activeTab === 'other' || activeTab === 'projection' ? null : urlCategoryId,
  );
  const [granularity, setGranularity] = React.useState<EvolutionGranularity>('daily');
  const [showSubcategories, setShowSubcategories] = React.useState<boolean>(false);

  const handleSelectCategory = React.useCallback(
    (categoryId: number | null) => {
      setSelectedCategoryId(categoryId);
      if (urlCategoryId !== null && categoryId !== urlCategoryId) {
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            next.delete('categoryId');
            next.delete('category_id');
            return next;
          },
          { replace: true },
        );
      }
    },
    [setSearchParams, urlCategoryId],
  );

  React.useEffect(() => {
    if (
      urlCategoryId !== null &&
      activeTab !== 'other' &&
      activeTab !== 'projection'
    ) {
      setSelectedCategoryId(urlCategoryId);
    }
  }, [activeTab, urlCategoryId]);

  const isProjectionTab = activeTab === 'projection';

  const overviewQuery = useAnalyticsOverview(
    {
      year,
      month,
      tab: isProjectionTab ? 'expense' : activeTab,
      date_reference: dateReference,
      include_pending: includePending,
    },
    !isProjectionTab,
  );

  const overview = overviewQuery.data;

  const availableCategories = React.useMemo<CategoryRankItemOut[]>(() => {
    if (!overview) return [];
    if (overview.all_categories.length > 0) return overview.all_categories;
    return overview.category_ranking;
  }, [overview]);

  // Synchronize selectedCategoryId when tab/month/profile changes
  React.useEffect(() => {
    if (activeTab === 'other' || activeTab === 'projection') {
      setSelectedCategoryId(null);
      return;
    }
    if (!overview) return;

    const validIds = new Set(availableCategories.map((c) => c.category_id));
    if (urlCategoryId !== null) {
      if (selectedCategoryId !== urlCategoryId) {
        setSelectedCategoryId(urlCategoryId);
      }
      return;
    }
    if (selectedCategoryId !== null && validIds.has(selectedCategoryId)) {
      return;
    }
    if (overview.default_category_id !== null && validIds.has(overview.default_category_id)) {
      setSelectedCategoryId(overview.default_category_id);
      return;
    }
    setSelectedCategoryId(availableCategories[0]?.category_id ?? null);
  }, [activeTab, availableCategories, overview, selectedCategoryId, urlCategoryId]);

  // Reset subcategory view when switching tabs
  React.useEffect(() => {
    setShowSubcategories(false);
  }, [activeTab]);

  const evolutionQuery = useCategoryEvolution({
    category_id:
      activeTab === 'other' || activeTab === 'projection'
        ? null
        : selectedCategoryId,
    year,
    month,
    granularity,
    include_subcategories: true,
    date_reference: dateReference,
    include_pending: includePending,
  });

  const evolution = evolutionQuery.data;

  const selectedCategoryMeta = React.useMemo(() => {
    if (selectedCategoryId === null) return null;
    return availableCategories.find((c) => c.category_id === selectedCategoryId) ?? null;
  }, [availableCategories, selectedCategoryId]);

  const openReportDetail = React.useCallback(
    (overrides: Partial<ReportFilterIn> = {}) => {
      const { start, end } = getMonthDateBounds(year, month);
      const baseReportType =
        activeTab === 'income' ? 'income' : activeTab === 'other' ? 'cashflow' : 'expense';

      const filter: ReportFilterIn = {
        report_type: baseReportType,
        date_start: start,
        date_end: end,
        date_reference: dateReference,
        status: includePending ? 'all' : 'effective',
        include_pending: includePending,
        recurrence_types: [],
        sort_by: 'amount_desc',
        group_by: 'category',
        chart_type: 'horizontal_bar',
        category_ids: [],
        tag_ids: [],
        account_ids: [],
        credit_card_ids: [],
        debit_only: false,
        ...overrides,
      };
      navigate('/reports/detail', { state: { filter } });
    },
    [activeTab, dateReference, includePending, month, navigate, year],
  );

  // Derived data for Ranking card
  const rankingData = React.useMemo(() => {
    const items = overview?.category_ranking ?? [];
    return items.slice(0, 6).map((item, idx) => ({
      ...item,
      valueReais: item.total_cents / 100,
      fillColor: item.color || FALLBACK_COLORS[idx % FALLBACK_COLORS.length],
      percentText: hidePercent ? '••%' : formatPercentBR(item.percent),
    }));
  }, [hidePercent, overview?.category_ranking]);

  const rankingSubtotalCents = React.useMemo(
    () => rankingData.reduce((acc, item) => acc + item.total_cents, 0),
    [rankingData],
  );

  const rankingSharePercent = React.useMemo(() => {
    const total = overview?.total_cents ?? 0;
    if (total <= 0) return 0;
    return Math.min(100, (rankingSubtotalCents / total) * 100);
  }, [overview?.total_cents, rankingSubtotalCents]);

  // Derived data for Recurrence donut (Receitas tab) — uses sharePercent to avoid colliding with Recharts' 0..1 percent
  const recurrenceItems = React.useMemo(() => {
    const rb = overview?.recurrence_breakdown;
    if (!rb) return [];
    const rows: {
      key: RecurrenceType;
      name: string;
      cents: number;
      sharePercent: number;
      color: string;
    }[] = [
      {
        key: 'fixed',
        name: 'Fixas',
        cents: rb.fixed_cents,
        sharePercent: rb.fixed_percent,
        color: '#2563EB',
      },
      {
        key: 'installment',
        name: 'Parceladas',
        cents: rb.installment_cents,
        sharePercent: rb.installment_percent,
        color: '#EF4444',
      },
      {
        key: 'variable',
        name: 'Variáveis',
        cents: rb.variable_cents,
        sharePercent: rb.variable_percent,
        color: '#F59E0B',
      },
    ];
    return rows;
  }, [overview?.recurrence_breakdown]);

  const recurrenceChartData = React.useMemo(
    () => recurrenceItems.filter((item) => item.cents > 0),
    [recurrenceItems],
  );

  // Derived data for Category Donut (Receitas tab) — omits `percent` so Recharts' 0..1 percent is never overwritten
  const categoryDonutData = React.useMemo(() => {
    return availableCategories
      .filter((item) => item.total_cents > 0)
      .map((item, idx) => {
        const { percent: sharePercent, ...rest } = item;
        return {
          ...rest,
          sharePercent,
          fillColor: item.color || FALLBACK_COLORS[idx % FALLBACK_COLORS.length],
        };
      });
  }, [availableCategories]);

  // Derived data for Category Treemap (Despesas tab)
  const categoryTreemapData = React.useMemo<CategoryTreemapItem[]>(() => {
    return availableCategories
      .filter((item) => item.total_cents > 0)
      .map((item, idx) => ({
        category_id: item.category_id,
        name: item.name,
        icon: item.icon,
        fillColor: item.color || FALLBACK_COLORS[idx % FALLBACK_COLORS.length],
        total_cents: item.total_cents,
        percent: item.percent,
      }));
  }, [availableCategories]);

  // Derived data for Category Evolution AreaChart
  const evolutionSeriesData = React.useMemo(() => {
    return (evolution?.series ?? []).map((point) => ({
      ...point,
      valueReais: point.total_cents / 100,
    }));
  }, [evolution?.series]);

  const evolutionColor =
    evolution?.category_color || selectedCategoryMeta?.color || '#F59E0B';

  const evolutionGradientId = React.useId().replace(/:/g, '');

  // Derived data for Cash Flow (Outros tab)
  const cashFlowData = React.useMemo(() => {
    return (overview?.cash_flow ?? []).map((point) => ({
      label: point.label,
      income: point.income_cents / 100,
      expense: point.expense_cents / 100,
      balance: point.balance_cents / 100,
      income_cents: point.income_cents,
      expense_cents: point.expense_cents,
      balance_cents: point.balance_cents,
    }));
  }, [overview?.cash_flow]);

  const isExpenseTab = activeTab === 'expense';
  const monthLabel = `${MONTH_NAMES_PT[month - 1] ?? ''} / ${year}`;
  const activeDomain: DomainKey =
    activeTab === 'expense'
      ? 'expenses'
      : activeTab === 'income'
        ? 'income'
        : 'analytics';
  const activeTheme = getDomainTheme(activeDomain);

  return (
    <div className="flex flex-col gap-5 pb-8">
      {/* Cabeçalho discreto com acento contextual dinâmico por aba */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <PageHeaderAccent domain={activeDomain} />
          <div className="flex items-center gap-2">
            <h1 className="text-base font-semibold tracking-tight text-slate-800 dark:text-slate-100">
              Gráficos & Análises
            </h1>
            <span className="text-xs text-slate-400 dark:text-slate-500">·</span>
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              {monthLabel}
            </span>
          </div>
        </div>
      </div>

      {/* Top Tabs Bar (faithful to desktop3.png) */}
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-card)]">
        <div
          role="tablist"
          aria-label="Tipo de análise gráfica"
          className="grid grid-cols-2 border-b border-[var(--border-hairline)] sm:grid-cols-4"
        >
          {(
            [
              {
                id: 'expense' as const,
                label: 'Despesas',
                domain: 'expenses' as DomainKey,
              },
              {
                id: 'income' as const,
                label: 'Receitas',
                domain: 'income' as DomainKey,
              },
              {
                id: 'other' as const,
                label: 'Outros',
                domain: 'analytics' as DomainKey,
              },
              {
                id: 'projection' as const,
                label: 'Projeção',
                domain: 'analytics' as DomainKey,
              },
            ] as const
          ).map((tab) => {
            const isActive = activeTab === tab.id;
            const tabTheme = getDomainTheme(tab.domain);
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={isActive}
                onClick={() => handleSelectTab(tab.id)}
                className={cn(
                  'relative -mb-px py-3.5 text-center text-sm font-semibold transition-colors cursor-pointer',
                  isActive
                    ? tabTheme.text
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200',
                )}
              >
                {tab.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      'absolute inset-x-0 bottom-0 h-0.5',
                      tabTheme.bar,
                    )}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Discreet filter controls bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-[var(--text-secondary)]">
            <Calendar className="h-3.5 w-3.5 text-slate-400" />
            <span className="font-medium text-slate-700 dark:text-slate-200">
              {isProjectionTab ? `A partir de ${monthLabel}` : monthLabel}
            </span>
            <span className="text-slate-300 dark:text-slate-700">•</span>
            <span className="font-medium">Data de referência:</span>
            <div className="inline-flex gap-0.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subcard)] p-0.5">
              {DATE_REFERENCE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setDateReference(opt.value)}
                  className={cn(
                    'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                    dateReference === opt.value
                      ? activeTheme.pillActive
                      : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {!isProjectionTab && (
            <div className="flex items-center gap-4">
              <label
                htmlFor="analytics-include-pending"
                className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer select-none"
              >
                <span>Considerar previsto</span>
                <Switch
                  id="analytics-include-pending"
                  checked={includePending}
                  onCheckedChange={setIncludePending}
                />
              </label>
            </div>
          )}
        </div>
      </div>

      {/* PROJEÇÃO TAB */}
      {isProjectionTab && (
        <BalanceProjectionTab
          year={year}
          month={month}
          dateReference={dateReference}
        />
      )}

      {/* Error state */}
      {!isProjectionTab && overviewQuery.isError && (
        <Card className="border-red-200 bg-red-50/50 dark:border-red-900/50 dark:bg-red-950/20">
          <CardContent className="flex flex-wrap items-center justify-between gap-4 py-5">
            <div className="flex items-center gap-3 text-red-700 dark:text-red-300">
              <AlertCircle className="h-5 w-5 shrink-0" />
              <div>
                <p className="text-sm font-semibold">
                  Não foi possível carregar os gráficos de {monthLabel}
                </p>
                <p className="text-xs opacity-80">
                  {overviewQuery.error instanceof ApiError
                    ? overviewQuery.error.message
                    : 'Verifique a conexão com a API local e tente novamente.'}
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => overviewQuery.refetch()}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Tentar novamente
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Loading state */}
      {!isProjectionTab && overviewQuery.isLoading && activeTab !== 'other' && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          <LoadingCardSkeleton />
          <LoadingCardSkeleton />
          <LoadingCardSkeleton />
          <LoadingCardSkeleton />
        </div>
      )}

      {!isProjectionTab && overviewQuery.isLoading && activeTab === 'other' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <LoadingCardSkeleton height="h-32" />
            <LoadingCardSkeleton height="h-32" />
            <LoadingCardSkeleton height="h-32" />
          </div>
          <LoadingCardSkeleton height="h-[400px]" />
        </div>
      )}

      {/* DESPESAS / RECEITAS: 2x2 Grid (faithful to desktop3.png) */}
      {!isProjectionTab && !overviewQuery.isLoading && overview && activeTab !== 'other' && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          {/* CARD 1: Ranking categorias */}
          <Card className="flex flex-col">
            <CardHeader className="pb-2">
              <CardTitle>Ranking categorias</CardTitle>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title="Expandir em Relatório Detalhado"
                  aria-label="Expandir Ranking categorias"
                  onClick={() =>
                    openReportDetail({
                      group_by: 'category',
                      chart_type: 'horizontal_bar',
                    })
                  }
                >
                  <ExternalLink className="h-4 w-4 text-slate-500" />
                </Button>
              </div>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col justify-between gap-4">
              {rankingData.length === 0 ? (
                <EmptyState
                  compact
                  domain={activeDomain}
                  icon={<BarChart3 className="h-5 w-5" />}
                  title={`Sem ${isExpenseTab ? 'despesas' : 'receitas'} neste período`}
                  description='Altere o mês, a data de referência ou ative "Considerar previsto" para consultar outros lançamentos.'
                />
              ) : (
                <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-12">
                  {/* Left: Horizontal BarChart */}
                  <div className="flex flex-col md:col-span-6">
                    <div className="h-[240px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={rankingData}
                          layout="vertical"
                          margin={{ top: 4, right: 20, left: 4, bottom: 4 }}
                          barCategoryGap="22%"
                        >
                          <CartesianGrid
                            horizontal={false}
                            strokeDasharray="3 3"
                            stroke="rgba(148,163,184,0.22)"
                          />
                          <XAxis
                            type="number"
                            tickFormatter={(val: number) =>
                              privacyMode
                                ? formatMoneyMasked(Math.round(val * 100), true)
                                : formatCompactReais(val)
                            }
                            tick={{ fontSize: 11, fill: '#94A3B8' }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            type="category"
                            dataKey="name"
                            width={84}
                            tick={{ fontSize: 11, fill: '#64748B' }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip
                            cursor={{ fill: 'rgba(148,163,184,0.1)' }}
                            content={({ active, payload }) => {
                              if (!active || !payload?.length) return null;
                              const row = payload[0].payload as (typeof rankingData)[number];
                              return (
                                <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
                                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                                    {row.name}
                                  </p>
                                  <p className="mt-0.5 text-slate-600 dark:text-slate-300">
                                    {formatMoneyMasked(row.total_cents, privacyMode)} ({row.percentText})
                                  </p>
                                </div>
                              );
                            }}
                          />
                          <Bar
                            dataKey="valueReais"
                            radius={[0, 14, 14, 0]}
                            barSize={26}
                            onClick={(entry) => {
                              const catId = (entry as unknown as { category_id?: number })
                                ?.category_id;
                              if (typeof catId === 'number') {
                                handleSelectCategory(catId);
                              }
                            }}
                            className="cursor-pointer"
                          >
                            {rankingData.map((entry) => (
                              <Cell
                                key={entry.category_id}
                                fill={entry.fillColor}
                                opacity={
                                  selectedCategoryId === null ||
                                  selectedCategoryId === entry.category_id
                                    ? 1
                                    : 0.72
                                }
                              />
                            ))}
                            <LabelList
                              dataKey="percentText"
                              position="insideRight"
                              fill="#ffffff"
                              fontSize={11}
                              fontWeight={600}
                            />
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <p className="mt-2 px-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                      Essas categorias totalizam{' '}
                      <MoneyValue
                        cents={rankingSubtotalCents}
                        size="xs"
                        tone="default"
                      />
                      . Elas representam{' '}
                      <strong className="font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                        {hidePercent
                          ? '••%'
                          : formatPercentBR(rankingSharePercent)}
                      </strong>{' '}
                      do total de{' '}
                      <MoneyValue
                        cents={overview.total_cents}
                        size="xs"
                        tone="default"
                      />
                      .
                    </p>
                  </div>

                  {/* Right: Clickable category list */}
                  <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)] p-2 md:col-span-6">
                    <div className="divide-y divide-[var(--border-hairline)]">
                      {rankingData.map((cat) => {
                        const isSelected = selectedCategoryId === cat.category_id;
                        return (
                          <div
                            key={cat.category_id}
                            role="button"
                            tabIndex={0}
                            onClick={() => handleSelectCategory(cat.category_id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleSelectCategory(cat.category_id);
                              }
                            }}
                            className={cn(
                              'flex items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 transition-colors cursor-pointer',
                              isSelected
                                ? 'bg-[var(--surface-card)] shadow-xs ring-1 ring-blue-500/40 dark:ring-blue-400/40'
                                : 'hover:bg-[var(--surface-card)]/70',
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white shadow-xs"
                                style={{ backgroundColor: cat.fillColor }}
                              >
                                <CategoryIcon name={cat.icon} className="h-4 w-4" />
                              </span>
                              <div className="min-w-0">
                                <p className="truncate text-sm font-medium text-slate-800 dark:text-slate-100">
                                  {cat.name}
                                </p>
                                <MoneyValue
                                  cents={cat.total_cents}
                                  size="xs"
                                  tone="muted"
                                />
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              <span
                                className="inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11px] font-semibold"
                                style={{
                                  backgroundColor: withAlpha(cat.fillColor, '1F'),
                                  color: cat.fillColor,
                                }}
                              >
                                <Tag className="h-3 w-3" />
                                {cat.percentText}
                              </span>
                              <button
                                type="button"
                                title={`Abrir relatório de ${cat.name}`}
                                aria-label={`Abrir relatório de ${cat.name}`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  openReportDetail({
                                    category_ids: [cat.category_id],
                                    group_by: 'subcategory',
                                    chart_type: 'horizontal_bar',
                                  });
                                }}
                                className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200 cursor-pointer"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* CARD 2: Evolução por Categoria */}
          <Card className="flex flex-col">
            <CardHeader className="pb-2">
              <div>
                <CardTitle>
                  {isExpenseTab ? 'Categoria Despesa' : 'Categoria Receita'}
                </CardTitle>
                <div className="mt-0.5">
                  <MoneyValue
                    cents={
                      evolution?.total_cents ??
                      selectedCategoryMeta?.total_cents ??
                      0
                    }
                    size="xs"
                    tone="muted"
                  />
                </div>
              </div>
              <div className="flex items-center gap-1">
                {selectedCategoryId !== null && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    title="Abrir relatório detalhado desta categoria"
                    aria-label="Abrir relatório desta categoria"
                    onClick={() =>
                      openReportDetail({
                        category_ids: [selectedCategoryId],
                        group_by: showSubcategories ? 'subcategory' : 'category',
                        chart_type:
                          granularity === 'monthly'
                            ? 'monthly_evolution'
                            : 'daily_evolution',
                      })
                    }
                  >
                    <FileText className="h-4 w-4 text-slate-500" />
                  </Button>
                )}
              </div>
            </CardHeader>

            <CardContent className="flex flex-1 flex-col gap-3">
              {/* Category dropdown + Subcategorias + Diário/Mensal toggles */}
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-[200px] flex-1">
                  <span className="mb-1 block text-[11px] font-medium text-slate-400 dark:text-slate-500">
                    Categorias
                  </span>
                  <div className="relative flex items-center">
                    <span
                      className="pointer-events-none absolute left-2.5 flex h-7 w-7 items-center justify-center rounded-full text-white"
                      style={{ backgroundColor: evolutionColor }}
                    >
                      <CategoryIcon
                        name={evolution?.category_icon ?? selectedCategoryMeta?.icon ?? 'tag'}
                        className="h-3.5 w-3.5"
                      />
                    </span>
                    <select
                      aria-label="Selecionar categoria para evolução"
                      value={selectedCategoryId ?? ''}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        handleSelectCategory(Number.isNaN(val) ? null : val);
                      }}
                      disabled={
                        availableCategories.length === 0 &&
                        selectedCategoryId === null
                      }
                      className="h-10 w-full appearance-none rounded-xl border border-slate-200/80 bg-slate-50/70 pl-11 pr-8 text-sm font-medium text-slate-800 transition-colors focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:bg-slate-900 dark:[color-scheme:dark]"
                    >
                      {selectedCategoryId !== null &&
                        !availableCategories.some(
                          (cat) => cat.category_id === selectedCategoryId,
                        ) && (
                          <option
                            value={selectedCategoryId}
                            className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
                          >
                            {evolution?.category_name ??
                              `Categoria #${selectedCategoryId}`}{' '}
                            — {formatMoneyMasked(evolution?.total_cents ?? 0, privacyMode)}
                          </option>
                        )}
                      {availableCategories.length === 0 &&
                      selectedCategoryId === null ? (
                        <option
                          value=""
                          className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
                        >
                          Nenhuma categoria disponível
                        </option>
                      ) : (
                        availableCategories.map((cat) => (
                          <option
                            key={cat.category_id}
                            value={cat.category_id}
                            className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
                          >
                            {cat.name} — {formatMoneyMasked(cat.total_cents, privacyMode)}
                          </option>
                        ))
                      )}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 h-4 w-4 text-slate-400" />
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowSubcategories((prev) => !prev)}
                    disabled={selectedCategoryId === null}
                    className={cn(
                      'inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer',
                      showSubcategories
                        ? 'bg-amber-100 text-amber-800 ring-1 ring-amber-400/50 dark:bg-amber-950/60 dark:text-amber-300'
                        : 'text-amber-600 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-950/30',
                    )}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    Subcategorias
                  </button>

                  {!showSubcategories && (
                    <div className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => setGranularity('daily')}
                        className={cn(
                          'rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer',
                          granularity === 'daily'
                            ? 'text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-300',
                        )}
                        style={
                          granularity === 'daily'
                            ? { backgroundColor: evolutionColor }
                            : undefined
                        }
                      >
                        Diário
                      </button>
                      <button
                        type="button"
                        onClick={() => setGranularity('monthly')}
                        className={cn(
                          'rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer',
                          granularity === 'monthly'
                            ? 'text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-300',
                        )}
                        style={
                          granularity === 'monthly'
                            ? { backgroundColor: evolutionColor }
                            : undefined
                        }
                      >
                        Mensal
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Chart or Subcategories Breakdown */}
              {selectedCategoryId === null ? (
                <EmptyState
                  compact
                  domain={activeDomain}
                  icon={<TrendingUp className="h-5 w-5" />}
                  title="Selecione uma categoria"
                  description="Escolha uma categoria acima para acompanhar sua evolução diária ou mensal."
                />
              ) : evolutionQuery.isLoading ? (
                <div className="h-[220px] w-full animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70" />
              ) : showSubcategories ? (
                <div className="flex h-[220px] flex-col justify-start gap-2.5 overflow-y-auto pr-1 pt-1">
                  {evolution && evolution.subcategories.length > 0 ? (
                    evolution.subcategories.map((sub, idx) => {
                      const subColor =
                        sub.color || evolutionColor || FALLBACK_COLORS[idx % FALLBACK_COLORS.length];
                      return (
                        <div
                          key={sub.category_id}
                          className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)] p-3"
                        >
                          <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2 font-medium text-slate-800 dark:text-slate-100">
                              <span
                                className="flex h-6 w-6 items-center justify-center rounded-full text-white"
                                style={{ backgroundColor: subColor }}
                              >
                                <CategoryIcon name={sub.icon} className="h-3.5 w-3.5" />
                              </span>
                              <span>{sub.name}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <MoneyValue
                                cents={sub.total_cents}
                                size="xs"
                                tone="default"
                              />
                              <Badge variant="secondary" className="text-[10px]">
                                {hidePercent
                                  ? '••%'
                                  : formatPercentBR(sub.percent)}
                              </Badge>
                            </div>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-700">
                            <div
                              className="h-full rounded-full transition-all duration-300"
                              style={{
                                width: `${Math.min(100, Math.max(2, sub.percent))}%`,
                                backgroundColor: subColor,
                              }}
                            />
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <EmptyState
                      compact
                      domain={activeDomain}
                      icon={<Layers className="h-5 w-5" />}
                      title="Sem subcategorias no período"
                      description="Nenhuma subcategoria teve movimentação para esta categoria."
                      actionLabel="Voltar à evolução"
                      onAction={() => setShowSubcategories(false)}
                    />
                  )}
                </div>
              ) : (
                <div className="h-[225px] w-full pt-1">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={evolutionSeriesData}
                      margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient
                          id={`areaGrad-${evolutionGradientId}`}
                          x1="0"
                          y1="0"
                          x2="0"
                          y2="1"
                        >
                          <stop offset="5%" stopColor={evolutionColor} stopOpacity={0.28} />
                          <stop offset="95%" stopColor={evolutionColor} stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        vertical={false}
                        strokeDasharray="3 3"
                        stroke="rgba(148,163,184,0.22)"
                      />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 10, fill: '#94A3B8' }}
                        axisLine={false}
                        tickLine={false}
                        interval={granularity === 'daily' ? 1 : 0}
                      />
                      <YAxis
                        tickFormatter={(val: number) =>
                          privacyMode
                            ? formatMoneyMasked(Math.round(val * 100), true)
                            : formatCompactReais(val)
                        }
                        tick={{ fontSize: 11, fill: '#94A3B8' }}
                        axisLine={false}
                        tickLine={false}
                        width={privacyMode ? 58 : 46}
                      />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const pt = payload[0].payload as (typeof evolutionSeriesData)[number];
                          return (
                            <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
                              <p className="font-semibold text-slate-900 dark:text-slate-100">
                                {granularity === 'daily' ? `Dia ${pt.label}` : pt.label} ({pt.period})
                              </p>
                              <p className="mt-0.5 font-medium" style={{ color: evolutionColor }}>
                                {formatMoneyMasked(pt.total_cents, privacyMode)}
                              </p>
                            </div>
                          );
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="valueReais"
                        stroke={evolutionColor}
                        strokeWidth={2}
                        fill={`url(#areaGrad-${evolutionGradientId})`}
                        dot={{
                          r: 3,
                          fill: evolutionColor,
                          strokeWidth: 0,
                        }}
                        activeDot={{
                          r: 5,
                          fill: evolutionColor,
                          stroke: '#ffffff',
                          strokeWidth: 2,
                        }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>

          {/* CARD 3: Por recorrência (Waffle Plot para Despesas / Rosca para Receitas) */}
          <Card className="flex flex-col">
            <CardHeader className="pb-2">
              <CardTitle>
                {isExpenseTab ? 'Despesas por recorrência' : 'Receitas por recorrência'}
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col justify-between gap-4">
              {isExpenseTab ? (
                <RecurrenceWaffleChart
                  breakdown={overview.recurrence_breakdown}
                  onSelectRecurrence={(recurrence) =>
                    openReportDetail({
                      recurrence_types: [recurrence],
                      group_by: 'category',
                      chart_type: 'horizontal_bar',
                    })
                  }
                />
              ) : recurrenceChartData.length === 0 ? (
                <EmptyState
                  compact
                  domain="income"
                  icon={<BarChart3 className="h-5 w-5" />}
                  title="Sem dados de recorrência"
                  description="Nenhuma receita registrada neste período para agrupar por recorrência."
                />
              ) : (
                <>
                  <div className="relative mx-auto h-[210px] w-full max-w-[280px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={recurrenceChartData}
                          dataKey="cents"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={56}
                          outerRadius={90}
                          paddingAngle={2}
                          strokeWidth={2}
                          stroke="#ffffff"
                          labelLine={false}
                          label={(props) =>
                            renderDonutSliceLabel({ ...props, hidePercent })
                          }
                        >
                          {recurrenceChartData.map((entry) => (
                            <Cell key={entry.key} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const row = payload[0].payload as (typeof recurrenceItems)[number];
                            return (
                              <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
                                <p className="font-semibold text-slate-900 dark:text-slate-100">
                                  {row.name}
                                </p>
                                <p className="mt-0.5 text-slate-600 dark:text-slate-300">
                                  {formatMoneyMasked(row.cents, privacyMode)} (
                                  {hidePercent
                                    ? '••%'
                                    : formatPercentBR(row.sharePercent)}
                                  )
                                </p>
                              </div>
                            );
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                      <MoneyValue
                        cents={overview.recurrence_breakdown.total_cents}
                        size="sm"
                        tone="default"
                      />
                    </div>
                  </div>

                  {/* Recurrence legend list */}
                  <div className="divide-y divide-[var(--border-hairline)] rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)] px-3 py-1">
                    {recurrenceItems.map((row) => (
                      <button
                        key={row.key}
                        type="button"
                        onClick={() =>
                          openReportDetail({
                            recurrence_types: [row.key],
                            group_by: 'category',
                            chart_type: 'horizontal_bar',
                          })
                        }
                        className="flex w-full items-center justify-between gap-3 py-2.5 text-left transition-colors hover:opacity-80 cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: row.color }}
                          />
                          <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                            {row.name}
                          </span>
                          <span className="text-xs tabular-nums text-slate-400 dark:text-slate-500">
                            (
                            {hidePercent
                              ? '••%'
                              : formatPercentBR(row.sharePercent)}
                            )
                          </span>
                        </div>
                        <MoneyValue
                          cents={row.cents}
                          size="sm"
                          tone="default"
                        />
                      </button>
                    ))}
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* CARD 4: Por categoria (Treemap estilo índice para Despesas / Rosca para Receitas) */}
          <Card className="flex flex-col">
            <CardHeader className="pb-2">
              <CardTitle>
                {isExpenseTab ? 'Despesas por categoria' : 'Receitas por categoria'}
              </CardTitle>
              <Button
                variant="ghost"
                size="icon-sm"
                title={
                  isExpenseTab
                    ? 'Expandir em Relatório Detalhado'
                    : 'Expandir em Relatório Detalhado (Donut)'
                }
                aria-label="Expandir distribuição por categoria"
                onClick={() =>
                  openReportDetail({
                    group_by: 'category',
                    chart_type: 'donut',
                  })
                }
              >
                <ExternalLink className="h-4 w-4 text-slate-500" />
              </Button>
            </CardHeader>
            <CardContent className="flex flex-1 items-center">
              {isExpenseTab ? (
                <CategoryExpenseTreemap
                  items={categoryTreemapData}
                  totalCents={overview.total_cents}
                  selectedCategoryId={selectedCategoryId}
                  onSelectCategory={handleSelectCategory}
                />
              ) : categoryDonutData.length === 0 ? (
                <EmptyState
                  compact
                  domain="income"
                  icon={<Tag className="h-5 w-5" />}
                  title="Sem categorias neste período"
                  description="Nenhuma receita categorizada foi encontrada para o filtro atual."
                  className="w-full"
                />
              ) : (
                <div className="grid w-full grid-cols-1 items-center gap-4 md:grid-cols-12">
                  {/* Left: Category Donut */}
                  <div className="relative mx-auto h-[230px] w-full max-w-[250px] md:col-span-6">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={categoryDonutData}
                          dataKey="total_cents"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={60}
                          outerRadius={96}
                          paddingAngle={1.5}
                          strokeWidth={2}
                          stroke="#ffffff"
                          labelLine={false}
                          label={(props) =>
                            renderDonutSliceLabel({ ...props, hidePercent })
                          }
                          onClick={(entry) => {
                            const catId = (entry as unknown as { category_id?: number })
                              ?.category_id;
                            if (typeof catId === 'number') {
                              handleSelectCategory(catId);
                            }
                          }}
                          className="cursor-pointer"
                        >
                          {categoryDonutData.map((entry) => (
                            <Cell
                              key={entry.category_id}
                              fill={entry.fillColor}
                              opacity={
                                selectedCategoryId === null ||
                                selectedCategoryId === entry.category_id
                                  ? 1
                                  : 0.7
                              }
                            />
                          ))}
                        </Pie>
                        <Tooltip
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const row = payload[0].payload as (typeof categoryDonutData)[number];
                            return (
                              <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
                                <p className="font-semibold text-slate-900 dark:text-slate-100">
                                  {row.name}
                                </p>
                                <p className="mt-0.5 text-slate-600 dark:text-slate-300">
                                  {formatMoneyMasked(row.total_cents, privacyMode)} (
                                  {hidePercent
                                    ? '••%'
                                    : formatPercentBR(row.sharePercent)}
                                  )
                                </p>
                              </div>
                            );
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                      <MoneyValue
                        cents={overview.total_cents}
                        size="sm"
                        tone="default"
                      />
                    </div>
                  </div>

                  {/* Right: Scrollable category list */}
                  <div className="max-h-[260px] overflow-y-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)] p-2 md:col-span-6">
                    <div className="divide-y divide-[var(--border-hairline)]">
                      {categoryDonutData.map((cat) => {
                        const isSelected = selectedCategoryId === cat.category_id;
                        return (
                          <button
                            key={cat.category_id}
                            type="button"
                            onClick={() => handleSelectCategory(cat.category_id)}
                            className={cn(
                              'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer',
                              isSelected
                                ? 'bg-[var(--surface-card)] shadow-xs ring-1 ring-blue-500/40 dark:ring-blue-400/40'
                                : 'hover:bg-[var(--surface-card)]/70',
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white"
                                style={{ backgroundColor: cat.fillColor }}
                              >
                                <CategoryIcon name={cat.icon} className="h-4 w-4" />
                              </span>
                              <div className="min-w-0">
                                <p className="truncate text-sm font-medium text-slate-800 dark:text-slate-100">
                                  {cat.name}
                                </p>
                                <MoneyValue
                                  cents={cat.total_cents}
                                  size="xs"
                                  tone="muted"
                                />
                              </div>
                            </div>
                            <span
                              className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums"
                              style={{
                                backgroundColor: withAlpha(cat.fillColor, '1F'),
                                color: cat.fillColor,
                              }}
                            >
                              {hidePercent
                                ? '••%'
                                : formatPercentBR(cat.sharePercent)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* OUTROS TAB: Cash Flow ComposedChart + 3 Transfers KPI Cards */}
      {!overviewQuery.isLoading && overview && activeTab === 'other' && (
        <div className="space-y-5">
          {/* 3 KPI Cards for Transfers */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Card>
              <CardContent className="flex items-start justify-between gap-4 pt-5">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-[var(--text-secondary)]">
                    Valor poupado
                  </p>
                  <MoneyValue
                    cents={overview.transfers_summary.saved_cents}
                    size="lg"
                    tone="income"
                    className="mt-1.5 text-2xl"
                  />
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Transferido para reservas fora do saldo geral
                  </p>
                </div>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-600 dark:bg-emerald-950/70 dark:text-emerald-400">
                  <PiggyBank className="h-5 w-5" />
                </span>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="flex items-start justify-between gap-4 pt-5">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-[var(--text-secondary)]">
                    Retiradas / Resgates
                  </p>
                  <MoneyValue
                    cents={overview.transfers_summary.withdrawal_cents}
                    size="lg"
                    tone="inherit"
                    className="mt-1.5 text-2xl text-amber-600 dark:text-amber-400"
                  />
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Resgatado de contas fora do saldo geral
                  </p>
                </div>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-600 dark:bg-amber-950/70 dark:text-amber-400">
                  <ArrowDownLeft className="h-5 w-5" />
                </span>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="flex items-start justify-between gap-4 pt-5">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-[var(--text-secondary)]">
                    Transferências neutras
                  </p>
                  <MoneyValue
                    cents={overview.transfers_summary.neutral_transfer_cents}
                    size="lg"
                    tone="default"
                    className="mt-1.5 text-2xl"
                  />
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Movimentações internas sem impacto no saldo global
                  </p>
                </div>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  <ArrowLeftRight className="h-5 w-5" />
                </span>
              </CardContent>
            </Card>
          </div>

          {/* Cash Flow ComposedChart (6 months) */}
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Fluxo de caixa (últimos 6 meses)</CardTitle>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Comparativo mensal de receitas, despesas e saldo líquido
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const endBounds = getMonthDateBounds(year, month);
                  const startDate = new Date(year, month - 6, 1);
                  const startStr = `${startDate.getFullYear()}-${pad2(startDate.getMonth() + 1)}-01`;
                  openReportDetail({
                    report_type: 'cashflow',
                    date_start: startStr,
                    date_end: endBounds.end,
                    group_by: 'category',
                    chart_type: 'monthly_evolution',
                  });
                }}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Abrir detalhado
              </Button>
            </CardHeader>
            <CardContent>
              {cashFlowData.length === 0 ? (
                <EmptyState
                  compact
                  domain="analytics"
                  icon={<BarChart3 className="h-5 w-5" />}
                  title="Sem dados de fluxo de caixa"
                  description="Nenhuma movimentação registrada nos últimos 6 meses."
                />
              ) : (
                <div className="h-[340px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={cashFlowData}
                      margin={{ top: 12, right: 16, left: 4, bottom: 4 }}
                    >
                      <CartesianGrid
                        vertical={false}
                        strokeDasharray="3 3"
                        stroke="rgba(148,163,184,0.22)"
                      />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 12, fill: '#64748B' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(val: number) =>
                          privacyMode
                            ? formatMoneyMasked(Math.round(val * 100), true)
                            : formatCompactReais(val)
                        }
                        tick={{ fontSize: 11, fill: '#94A3B8' }}
                        axisLine={false}
                        tickLine={false}
                        width={privacyMode ? 62 : 56}
                      />
                      <Tooltip
                        cursor={{ fill: 'rgba(148,163,184,0.08)' }}
                        content={({ active, payload, label }) => {
                          if (!active || !payload?.length) return null;
                          const row = payload[0].payload as (typeof cashFlowData)[number];
                          return (
                            <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
                              <p className="mb-1.5 font-semibold text-slate-900 dark:text-slate-100">
                                {label}
                              </p>
                              <div className="space-y-1">
                                <p className="flex items-center justify-between gap-4">
                                  <span className="text-emerald-600 dark:text-emerald-400">
                                    Receitas
                                  </span>
                                  <span className="font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                                    {formatMoneyMasked(row.income_cents, privacyMode)}
                                  </span>
                                </p>
                                <p className="flex items-center justify-between gap-4">
                                  <span className="text-red-600 dark:text-red-400">
                                    Despesas
                                  </span>
                                  <span className="font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                                    {formatMoneyMasked(row.expense_cents, privacyMode)}
                                  </span>
                                </p>
                                <p className="flex items-center justify-between gap-4 border-t border-slate-100 pt-1 dark:border-slate-800">
                                  <span className="text-blue-600 dark:text-blue-400">
                                    Saldo
                                  </span>
                                  <span
                                    className={cn(
                                      'font-bold tabular-nums',
                                      privacyMode
                                        ? 'text-slate-700 dark:text-slate-300'
                                        : row.balance_cents >= 0
                                          ? 'text-emerald-600 dark:text-emerald-400'
                                          : 'text-red-600 dark:text-red-400',
                                    )}
                                  >
                                    {formatMoneyMasked(row.balance_cents, privacyMode)}
                                  </span>
                                </p>
                              </div>
                            </div>
                          );
                        }}
                      />
                      <Legend
                        wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
                      />
                      <Bar
                        dataKey="income"
                        name="Receitas"
                        fill="#10B981"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={36}
                      />
                      <Bar
                        dataKey="expense"
                        name="Despesas"
                        fill="#EF4444"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={36}
                      />
                      <Line
                        type="monotone"
                        dataKey="balance"
                        name="Saldo"
                        stroke="#2563EB"
                        strokeWidth={2.5}
                        dot={{ r: 4, fill: '#2563EB', strokeWidth: 2, stroke: '#ffffff' }}
                        activeDot={{ r: 6 }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
