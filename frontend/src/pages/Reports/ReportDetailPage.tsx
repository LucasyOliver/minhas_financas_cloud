import * as React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlignLeft,
  ArrowLeft,
  BarChart2,
  BarChart3,
  CheckCircle2,
  Clock,
  CreditCard,
  List,
  PieChart as PieChartIcon,
  RotateCcw,
  SlidersHorizontal,
  TrendingUp,
  X,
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

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useReportQuery } from '@/hooks/useReports';
import { formatCentsToBRL, formatPercentBR } from '@/lib/currency';
import { cn } from '@/lib/utils';
import { CategoryIcon } from '@/pages/Categories/CategoryFormDialog';
import { useAppState } from '@/stores/appStore';
import { ApiError } from '@/types/common';
import type {
  ReportFilterIn,
  ReportGroupBy,
  ReportGroupItemOut,
  ReportType,
} from '@/types/reports';
import type { TransactionOut } from '@/types/transactions';

type DetailViewMode = 'bars' | 'donut' | 'list' | 'evolution';
type BarOrientation = 'horizontal' | 'vertical';

const FALLBACK_COLORS = [
  '#0EA5E9',
  '#F59E0B',
  '#EF4444',
  '#8B5CF6',
  '#0D9488',
  '#3B82F6',
  '#EC4899',
  '#10B981',
  '#F97316',
  '#6366F1',
];

const GROUP_HEADER_LABELS: Record<ReportGroupBy, string> = {
  none: 'Grupo',
  category: 'Categoria',
  subcategory: 'Subcategoria',
  account: 'Conta',
  card: 'Cartão',
  tag: 'Tag',
};

const REPORT_TYPE_LABELS: Record<ReportType, string> = {
  expense: 'Despesas',
  income: 'Receitas',
  cashflow: 'Fluxo de caixa',
  all: 'Todos',
};

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function buildDefaultFilter(year: number, month: number): ReportFilterIn {
  const lastDay = new Date(year, month, 0).getDate();
  return {
    report_type: 'expense',
    date_start: `${year}-${pad2(month)}-01`,
    date_end: `${year}-${pad2(month)}-${pad2(lastDay)}`,
    date_reference: 'due',
    status: 'all',
    include_pending: true,
    recurrence_types: [],
    sort_by: 'amount_desc',
    group_by: 'category',
    chart_type: 'horizontal_bar',
    category_ids: [],
    tag_ids: [],
    account_ids: [],
    credit_card_ids: [],
    debit_only: false,
  };
}

function formatISODateBR(iso: string | null): string {
  if (!iso) return '—';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatPlainBRL(cents: number): string {
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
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

function getInitialViewMode(filter: ReportFilterIn): DetailViewMode {
  if (filter.chart_type === 'donut') return 'donut';
  if (
    filter.chart_type === 'daily_evolution' ||
    filter.chart_type === 'monthly_evolution'
  ) {
    return 'evolution';
  }
  if (filter.group_by === 'none') return 'list';
  return 'bars';
}

function getInitialBarOrientation(filter: ReportFilterIn): BarOrientation {
  return filter.chart_type === 'vertical_bar' ? 'vertical' : 'horizontal';
}

function matchesSelectedGroup(
  tx: TransactionOut,
  groupBy: ReportGroupBy,
  group: ReportGroupItemOut,
): boolean {
  const key = group.key;
  switch (groupBy) {
    case 'category':
      return (
        String(tx.category_id ?? '') === key ||
        (tx.parent_category_name ?? tx.category_name ?? '') === group.label
      );
    case 'subcategory':
      return (
        String(tx.category_id ?? '') === key ||
        (tx.category_name ?? '') === group.label
      );
    case 'account':
      return (
        String(tx.account_id ?? '') === key ||
        (tx.account_name ?? '') === group.label
      );
    case 'card':
      return (
        String(tx.credit_card_id ?? '') === key ||
        (tx.credit_card_name ?? '') === group.label
      );
    case 'tag':
      return tx.tags.some(
        (t) => String(t.id) === key || t.name === group.label,
      );
    default:
      return true;
  }
}

interface DonutSliceLabelProps {
  cx?: number;
  cy?: number;
  midAngle?: number;
  innerRadius?: number;
  outerRadius?: number;
  percent?: number;
  sharePercent?: number;
  payload?: { sharePercent?: number };
}

function renderDonutLabel({
  cx = 0,
  cy = 0,
  midAngle = 0,
  innerRadius = 0,
  outerRadius = 0,
  percent = 0,
  sharePercent,
  payload,
}: DonutSliceLabelProps) {
  const resolvedPercent =
    typeof sharePercent === 'number'
      ? sharePercent
      : typeof payload?.sharePercent === 'number'
        ? payload.sharePercent
        : percent <= 1
          ? percent * 100
          : percent;

  if (resolvedPercent < 5) return null;
  const rad = Math.PI / 180;
  const radius = innerRadius + (outerRadius - innerRadius) * 0.55;
  const x = cx + radius * Math.cos(-midAngle * rad);
  const y = cy + radius * Math.sin(-midAngle * rad);
  return (
    <text
      x={x}
      y={y}
      fill="#ffffff"
      textAnchor="middle"
      dominantBaseline="central"
      className="text-[11px] font-semibold"
    >
      {formatPercentBR(resolvedPercent)}
    </text>
  );
}

export function ReportDetailPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { year, month } = useAppState();

  const routeState = location.state as { filter?: ReportFilterIn } | null;

  const activeFilter = React.useMemo<ReportFilterIn>(() => {
    if (routeState?.filter) {
      return routeState.filter;
    }
    return buildDefaultFilter(year, month);
  }, [month, routeState?.filter, year]);

  const [viewMode, setViewMode] = React.useState<DetailViewMode>(() =>
    getInitialViewMode(activeFilter),
  );
  const [barOrientation, setBarOrientation] = React.useState<BarOrientation>(() =>
    getInitialBarOrientation(activeFilter),
  );
  const [selectedGroupKey, setSelectedGroupKey] = React.useState<string | null>(null);

  React.useEffect(() => {
    setViewMode(getInitialViewMode(activeFilter));
    setBarOrientation(getInitialBarOrientation(activeFilter));
    setSelectedGroupKey(null);
  }, [activeFilter]);

  const reportQuery = useReportQuery(activeFilter);
  const data = reportQuery.data;

  const chartGroups = React.useMemo(() => {
    return (data?.groups ?? []).map((group, idx) => ({
      ...group,
      fillColor: group.color || FALLBACK_COLORS[idx % FALLBACK_COLORS.length],
      valueReais: Math.abs(group.total_cents) / 100,
      plainLabel: formatPlainBRL(Math.abs(group.total_cents)),
    }));
  }, [data?.groups]);

  const donutGroups = React.useMemo(
    () =>
      chartGroups.map(({ percent: sharePercent, ...rest }) => ({
        ...rest,
        sharePercent,
      })),
    [chartGroups],
  );

  const selectedGroup = React.useMemo(() => {
    if (!selectedGroupKey) return null;
    return chartGroups.find((g) => g.key === selectedGroupKey) ?? null;
  }, [chartGroups, selectedGroupKey]);

  const displayedTransactions = React.useMemo(() => {
    const txs = data?.transactions ?? [];
    if (!selectedGroup) return txs;
    return txs.filter((tx) =>
      matchesSelectedGroup(tx, activeFilter.group_by, selectedGroup),
    );
  }, [activeFilter.group_by, data?.transactions, selectedGroup]);

  const seriesData = React.useMemo(() => {
    return (data?.series ?? []).map((pt) => ({
      ...pt,
      income: pt.income_cents / 100,
      expense: pt.expense_cents / 100,
      net: pt.net_cents / 100,
      primaryReais:
        activeFilter.report_type === 'income'
          ? pt.income_cents / 100
          : activeFilter.report_type === 'expense'
            ? pt.expense_cents / 100
            : pt.net_cents / 100,
    }));
  }, [activeFilter.report_type, data?.series]);

  const barChartHeight = Math.max(360, chartGroups.length * 56 + 64);

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/reports');
    }
  };

  const toggleGroupSelection = (key: string) => {
    setSelectedGroupKey((prev) => (prev === key ? null : key));
  };

  const getDisplayDate = (tx: TransactionOut): string => {
    if (activeFilter.date_reference === 'transaction') {
      return formatISODateBR(tx.date_transaction);
    }
    if (activeFilter.date_reference === 'effective') {
      return formatISODateBR(tx.date_effective ?? tx.date_due);
    }
    return formatISODateBR(tx.date_due);
  };

  return (
    <div className="flex flex-col gap-5 pb-8">
      {/* Top Header Bar (faithful to desktop6.png) */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white px-5 py-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleBack}
            aria-label="Voltar"
            title="Voltar"
            className="flex h-9 w-9 items-center justify-center rounded-full text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                Relatórios
              </h1>
              <Badge variant="secondary" className="text-[11px]">
                {REPORT_TYPE_LABELS[activeFilter.report_type]}
              </Badge>
              <span className="text-xs text-slate-400 dark:text-slate-500">
                {formatISODateBR(activeFilter.date_start)} –{' '}
                {formatISODateBR(activeFilter.date_end)}
              </span>
            </div>
            <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
              {data ? formatCentsToBRL(data.total_cents) : 'Carregando...'}
            </p>
          </div>
        </div>

        {/* Right: View Switcher Buttons (Donut, Barras, Lista, Evolução, Editar filtros) */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-full bg-slate-100/90 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setViewMode('donut')}
              title="Visualização em Donut"
              aria-label="Donut"
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors cursor-pointer',
                viewMode === 'donut'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100',
              )}
            >
              <PieChartIcon className="h-3.5 w-3.5" />
              <span>Donut</span>
            </button>

            <button
              type="button"
              onClick={() => setViewMode('bars')}
              title="Visualização em Barras"
              aria-label="Barras"
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors cursor-pointer',
                viewMode === 'bars'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100',
              )}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span>Barras</span>
            </button>

            {seriesData.length > 0 && (
              <button
                type="button"
                onClick={() => setViewMode('evolution')}
                title="Visualização de Evolução"
                aria-label="Evolução"
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors cursor-pointer',
                  viewMode === 'evolution'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100',
                )}
              >
                <TrendingUp className="h-3.5 w-3.5" />
                <span>Evolução</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setViewMode('list')}
              title="Lista de lançamentos"
              aria-label="Lista de lançamentos"
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors cursor-pointer',
                viewMode === 'list'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100',
              )}
            >
              <List className="h-3.5 w-3.5" />
              <span>Lista de lançamentos</span>
            </button>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              navigate('/reports', { state: { filter: activeFilter } })
            }
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Filtros
          </Button>
        </div>
      </div>

      {/* Error State */}
      {reportQuery.isError && (
        <Card className="border-red-200 bg-red-50/50 dark:border-red-900/50 dark:bg-red-950/20">
          <CardContent className="flex flex-wrap items-center justify-between gap-4 py-5">
            <div className="flex items-center gap-3 text-red-700 dark:text-red-300">
              <AlertCircle className="h-5 w-5 shrink-0" />
              <div>
                <p className="text-sm font-semibold">
                  Erro ao executar a consulta do relatório
                </p>
                <p className="text-xs opacity-80">
                  {reportQuery.error instanceof ApiError
                    ? reportQuery.error.message
                    : 'Tente novamente em instantes.'}
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => reportQuery.refetch()}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Tentar novamente
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Loading State */}
      {reportQuery.isLoading && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <Card className="h-[520px] animate-pulse lg:col-span-4">
            <CardContent className="space-y-3 pt-5">
              {Array.from({ length: 7 }).map((_, i) => (
                <div
                  key={i}
                  className="h-12 rounded-xl bg-slate-100 dark:bg-slate-800/70"
                />
              ))}
            </CardContent>
          </Card>
          <Card className="h-[520px] animate-pulse lg:col-span-8">
            <CardContent className="pt-5">
              <div className="h-[460px] rounded-xl bg-slate-100 dark:bg-slate-800/70" />
            </CardContent>
          </Card>
        </div>
      )}

      {/* Main Split Desktop Layout (grid-cols-1 lg:grid-cols-12, faithful to desktop6.png) */}
      {!reportQuery.isLoading && data && (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
          {/* LEFT PANEL (lg:col-span-4): Grouped Summary Table */}
          <Card className="overflow-hidden lg:col-span-4">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 text-xs font-semibold text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <span>{GROUP_HEADER_LABELS[activeFilter.group_by]}</span>
              <span>Total</span>
            </div>

            {chartGroups.length === 0 ? (
              <div className="space-y-3 p-5 text-sm">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {activeFilter.group_by === 'none'
                    ? 'Agrupamento desativado — resumo geral do período:'
                    : 'Nenhum grupo encontrado para os filtros aplicados.'}
                </p>
                <div className="space-y-2 rounded-xl bg-slate-50 p-3.5 dark:bg-slate-800/50">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 dark:text-slate-400">
                      Total receitas
                    </span>
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      {formatCentsToBRL(data.total_income_cents)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 dark:text-slate-400">
                      Total despesas
                    </span>
                    <span className="font-semibold text-red-600 dark:text-red-400">
                      {formatCentsToBRL(data.total_expense_cents)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-200 pt-2 text-xs dark:border-slate-700">
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      Lançamentos
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {data.transactions.length}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="max-h-[620px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
                {chartGroups.map((group) => {
                  const isSelected = selectedGroupKey === group.key;
                  return (
                    <button
                      key={group.key}
                      type="button"
                      onClick={() => toggleGroupSelection(group.key)}
                      className={cn(
                        'flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors cursor-pointer',
                        isSelected
                          ? 'bg-blue-50/80 dark:bg-blue-950/40'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60',
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white shadow-xs"
                          style={{ backgroundColor: group.fillColor }}
                        >
                          <CategoryIcon
                            name={group.icon ?? 'tag'}
                            className="h-4 w-4"
                          />
                        </span>
                        <div className="min-w-0">
                          <p
                            className={cn(
                              'truncate text-sm font-medium',
                              isSelected
                                ? 'text-blue-700 dark:text-blue-300'
                                : 'text-slate-800 dark:text-slate-100',
                            )}
                          >
                            {group.label}
                          </p>
                          <p className="text-[11px] text-slate-400 dark:text-slate-500">
                            {formatPercentBR(group.percent)} •{' '}
                            {group.transaction_count}{' '}
                            {group.transaction_count === 1
                              ? 'lançamento'
                              : 'lançamentos'}
                          </p>
                        </div>
                      </div>

                      <span className="shrink-0 text-sm font-semibold text-slate-800 dark:text-slate-100">
                        {formatCentsToBRL(group.total_cents)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Totals Footer */}
            {(activeFilter.report_type === 'cashflow' ||
              activeFilter.report_type === 'all') && (
              <div className="space-y-1.5 border-t border-slate-100 bg-slate-50/70 px-5 py-3 text-xs dark:border-slate-800 dark:bg-slate-800/30">
                <div className="flex justify-between">
                  <span className="text-slate-500">Receitas</span>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    {formatCentsToBRL(data.total_income_cents)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Despesas</span>
                  <span className="font-semibold text-red-600 dark:text-red-400">
                    {formatCentsToBRL(data.total_expense_cents)}
                  </span>
                </div>
                {(data.saved_cents > 0 || data.withdrawal_cents > 0) && (
                  <div className="flex justify-between pt-1 text-[11px] text-slate-400">
                    <span>Poupado: {formatCentsToBRL(data.saved_cents)}</span>
                    <span>Resgates: {formatCentsToBRL(data.withdrawal_cents)}</span>
                  </div>
                )}
              </div>
            )}
          </Card>

          {/* RIGHT PANEL (lg:col-span-8): Visualization or Transactions List */}
          <Card className="lg:col-span-8">
            <CardContent className="p-5">
              {/* Selected Group Highlight Banner */}
              {selectedGroup && (
                <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-blue-200/80 bg-blue-50/70 px-3.5 py-2 text-xs text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-200">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: selectedGroup.fillColor }}
                    />
                    <span>
                      Destacando <strong>{selectedGroup.label}</strong> (
                      {formatCentsToBRL(selectedGroup.total_cents)} •{' '}
                      {formatPercentBR(selectedGroup.percent)})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedGroupKey(null)}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium hover:bg-blue-100 dark:hover:bg-blue-900/60 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                    Limpar
                  </button>
                </div>
              )}

              {/* MODE 1: BARS (Vertical | Horizontal segmented switcher faithful to desktop6.png) */}
              {viewMode === 'bars' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-2 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
                    <button
                      type="button"
                      onClick={() => setBarOrientation('vertical')}
                      className={cn(
                        'flex items-center justify-center gap-2 py-2 text-xs font-semibold transition-colors cursor-pointer',
                        barOrientation === 'vertical'
                          ? 'bg-red-50 text-red-600 ring-1 ring-inset ring-red-300 dark:bg-red-950/40 dark:text-red-400 dark:ring-red-800'
                          : 'bg-white text-slate-600 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800',
                      )}
                    >
                      <BarChart2 className="h-4 w-4" />
                      Vertical
                    </button>
                    <button
                      type="button"
                      onClick={() => setBarOrientation('horizontal')}
                      className={cn(
                        'flex items-center justify-center gap-2 border-l border-slate-200 py-2 text-xs font-semibold transition-colors dark:border-slate-700 cursor-pointer',
                        barOrientation === 'horizontal'
                          ? 'bg-red-50 text-red-600 ring-1 ring-inset ring-red-300 dark:bg-red-950/40 dark:text-red-400 dark:ring-red-800'
                          : 'bg-white text-slate-600 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800',
                      )}
                    >
                      <AlignLeft className="h-4 w-4" />
                      Horizontal
                    </button>
                  </div>

                  {chartGroups.length === 0 ? (
                    <div className="flex h-80 flex-col items-center justify-center gap-2 text-center text-slate-400">
                      <BarChart3 className="h-10 w-10 opacity-40" />
                      <p className="text-sm font-medium">
                        Nenhum dado agrupado para exibir no gráfico de barras
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setViewMode('list')}
                      >
                        Ver lista de lançamentos
                      </Button>
                    </div>
                  ) : barOrientation === 'horizontal' ? (
                    <div style={{ height: barChartHeight }} className="w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={chartGroups}
                          layout="vertical"
                          margin={{ top: 8, right: 82, left: 8, bottom: 8 }}
                          barCategoryGap="24%"
                        >
                          <CartesianGrid
                            horizontal={false}
                            stroke="rgba(148,163,184,0.22)"
                          />
                          <XAxis
                            type="number"
                            tickFormatter={formatCompactReais}
                            tick={{ fontSize: 11, fill: '#94A3B8' }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            type="category"
                            dataKey="label"
                            width={104}
                            tick={{ fontSize: 12, fill: '#64748B' }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip
                            cursor={{ fill: 'rgba(148,163,184,0.08)' }}
                            content={({ active, payload }) => {
                              if (!active || !payload?.length) return null;
                              const row = payload[0].payload as (typeof chartGroups)[number];
                              return (
                                <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
                                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                                    {row.label}
                                  </p>
                                  <p className="mt-0.5 text-slate-600 dark:text-slate-300">
                                    {formatCentsToBRL(row.total_cents)} ({formatPercentBR(row.percent)})
                                  </p>
                                  <p className="text-[11px] text-slate-400">
                                    {row.transaction_count}{' '}
                                    {row.transaction_count === 1
                                      ? 'lançamento'
                                      : 'lançamentos'}
                                  </p>
                                </div>
                              );
                            }}
                          />
                          <Bar
                            dataKey="valueReais"
                            radius={[0, 16, 16, 0]}
                            barSize={32}
                            onClick={(entry) => {
                              const key = (entry as unknown as { key?: string })?.key;
                              if (key) toggleGroupSelection(key);
                            }}
                            className="cursor-pointer"
                          >
                            {chartGroups.map((entry) => (
                              <Cell
                                key={entry.key}
                                fill={entry.fillColor}
                                opacity={
                                  selectedGroupKey === null ||
                                  selectedGroupKey === entry.key
                                    ? 1
                                    : 0.3
                                }
                              />
                            ))}
                            <LabelList
                              dataKey="plainLabel"
                              position="right"
                              fill="#64748B"
                              fontSize={11}
                              fontWeight={600}
                              offset={8}
                            />
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <div className="h-[440px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={chartGroups}
                          margin={{ top: 24, right: 16, left: 4, bottom: 32 }}
                        >
                          <CartesianGrid
                            vertical={false}
                            strokeDasharray="3 3"
                            stroke="rgba(148,163,184,0.22)"
                          />
                          <XAxis
                            dataKey="label"
                            tick={{ fontSize: 11, fill: '#64748B' }}
                            axisLine={false}
                            tickLine={false}
                            interval={0}
                            angle={chartGroups.length > 6 ? -25 : 0}
                            textAnchor={chartGroups.length > 6 ? 'end' : 'middle'}
                            height={chartGroups.length > 6 ? 60 : 32}
                          />
                          <YAxis
                            tickFormatter={formatCompactReais}
                            tick={{ fontSize: 11, fill: '#94A3B8' }}
                            axisLine={false}
                            tickLine={false}
                            width={54}
                          />
                          <Tooltip
                            cursor={{ fill: 'rgba(148,163,184,0.08)' }}
                            content={({ active, payload }) => {
                              if (!active || !payload?.length) return null;
                              const row = payload[0].payload as (typeof chartGroups)[number];
                              return (
                                <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
                                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                                    {row.label}
                                  </p>
                                  <p className="mt-0.5 text-slate-600 dark:text-slate-300">
                                    {formatCentsToBRL(row.total_cents)} ({formatPercentBR(row.percent)})
                                  </p>
                                </div>
                              );
                            }}
                          />
                          <Bar
                            dataKey="valueReais"
                            radius={[10, 10, 0, 0]}
                            maxBarSize={52}
                            onClick={(entry) => {
                              const key = (entry as unknown as { key?: string })?.key;
                              if (key) toggleGroupSelection(key);
                            }}
                            className="cursor-pointer"
                          >
                            {chartGroups.map((entry) => (
                              <Cell
                                key={entry.key}
                                fill={entry.fillColor}
                                opacity={
                                  selectedGroupKey === null ||
                                  selectedGroupKey === entry.key
                                    ? 1
                                    : 0.3
                                }
                              />
                            ))}
                            <LabelList
                              dataKey="plainLabel"
                              position="top"
                              fill="#64748B"
                              fontSize={11}
                              fontWeight={600}
                              offset={6}
                            />
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              )}

              {/* MODE 2: DONUT */}
              {viewMode === 'donut' && (
                <div>
                  {chartGroups.length === 0 ? (
                    <div className="flex h-80 flex-col items-center justify-center gap-2 text-slate-400">
                      <PieChartIcon className="h-10 w-10 opacity-40" />
                      <p className="text-sm font-medium">
                        Nenhum dado agrupado para o gráfico Donut
                      </p>
                    </div>
                  ) : (
                    <div className="relative mx-auto h-[420px] w-full max-w-[460px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={donutGroups}
                            dataKey="valueReais"
                            nameKey="label"
                            cx="50%"
                            cy="50%"
                            innerRadius={95}
                            outerRadius={165}
                            paddingAngle={2}
                            strokeWidth={2}
                            stroke="#ffffff"
                            labelLine={false}
                            label={renderDonutLabel}
                            onClick={(entry) => {
                              const key = (entry as unknown as { key?: string })?.key;
                              if (key) toggleGroupSelection(key);
                            }}
                            className="cursor-pointer"
                          >
                            {donutGroups.map((entry) => (
                              <Cell
                                key={entry.key}
                                fill={entry.fillColor}
                                opacity={
                                  selectedGroupKey === null ||
                                  selectedGroupKey === entry.key
                                    ? 1
                                    : 0.3
                                }
                              />
                            ))}
                          </Pie>
                          <Tooltip
                            content={({ active, payload }) => {
                              if (!active || !payload?.length) return null;
                              const row = payload[0].payload as (typeof donutGroups)[number];
                              return (
                                <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
                                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                                    {row.label}
                                  </p>
                                  <p className="mt-0.5 text-slate-600 dark:text-slate-300">
                                    {formatCentsToBRL(row.total_cents)} ({formatPercentBR(row.sharePercent)})
                                  </p>
                                </div>
                              );
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
                        <span className="max-w-[160px] truncate text-xs font-medium text-slate-500 dark:text-slate-400">
                          {selectedGroup ? selectedGroup.label : 'Total'}
                        </span>
                        <span className="mt-0.5 text-lg font-bold text-slate-900 dark:text-slate-100">
                          {formatCentsToBRL(
                            selectedGroup ? selectedGroup.total_cents : data.total_cents,
                          )}
                        </span>
                        {selectedGroup && (
                          <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                            {formatPercentBR(selectedGroup.percent)}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* MODE 3: EVOLUTION SERIES */}
              {viewMode === 'evolution' && (
                <div>
                  {seriesData.length === 0 ? (
                    <div className="flex h-80 flex-col items-center justify-center gap-2 text-slate-400">
                      <TrendingUp className="h-10 w-10 opacity-40" />
                      <p className="text-sm font-medium">
                        Sem série temporal disponível para este filtro
                      </p>
                    </div>
                  ) : activeFilter.report_type === 'cashflow' ||
                    activeFilter.report_type === 'all' ? (
                    <div className="h-[420px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart
                          data={seriesData}
                          margin={{ top: 12, right: 16, left: 4, bottom: 8 }}
                        >
                          <CartesianGrid
                            vertical={false}
                            strokeDasharray="3 3"
                            stroke="rgba(148,163,184,0.22)"
                          />
                          <XAxis
                            dataKey="period"
                            tick={{ fontSize: 11, fill: '#64748B' }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            tickFormatter={formatCompactReais}
                            tick={{ fontSize: 11, fill: '#94A3B8' }}
                            axisLine={false}
                            tickLine={false}
                            width={56}
                          />
                          <Tooltip
                            content={({ active, payload }) => {
                              if (!active || !payload?.length) return null;
                              const pt = payload[0].payload as (typeof seriesData)[number];
                              return (
                                <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
                                  <p className="mb-1 font-semibold text-slate-900 dark:text-slate-100">
                                    {pt.period}
                                  </p>
                                  <p className="text-emerald-600 dark:text-emerald-400">
                                    Receitas: {formatCentsToBRL(pt.income_cents)}
                                  </p>
                                  <p className="text-red-600 dark:text-red-400">
                                    Despesas: {formatCentsToBRL(pt.expense_cents)}
                                  </p>
                                  <p className="mt-1 border-t border-slate-100 pt-1 font-semibold text-blue-600 dark:border-slate-800 dark:text-blue-400">
                                    Líquido: {formatCentsToBRL(pt.net_cents)}
                                  </p>
                                </div>
                              );
                            }}
                          />
                          <Legend />
                          <Bar
                            dataKey="income"
                            name="Receitas"
                            fill="#10B981"
                            radius={[6, 6, 0, 0]}
                            maxBarSize={32}
                          />
                          <Bar
                            dataKey="expense"
                            name="Despesas"
                            fill="#EF4444"
                            radius={[6, 6, 0, 0]}
                            maxBarSize={32}
                          />
                          <Line
                            type="monotone"
                            dataKey="net"
                            name="Saldo líquido"
                            stroke="#2563EB"
                            strokeWidth={2.5}
                            dot={{ r: 3.5 }}
                          />
                        </ComposedChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <div className="h-[420px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart
                          data={seriesData}
                          margin={{ top: 12, right: 16, left: 4, bottom: 8 }}
                        >
                          <CartesianGrid
                            vertical={false}
                            strokeDasharray="3 3"
                            stroke="rgba(148,163,184,0.22)"
                          />
                          <XAxis
                            dataKey="period"
                            tick={{ fontSize: 11, fill: '#64748B' }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            tickFormatter={formatCompactReais}
                            tick={{ fontSize: 11, fill: '#94A3B8' }}
                            axisLine={false}
                            tickLine={false}
                            width={56}
                          />
                          <Tooltip
                            content={({ active, payload }) => {
                              if (!active || !payload?.length) return null;
                              const pt = payload[0].payload as (typeof seriesData)[number];
                              const cents =
                                activeFilter.report_type === 'income'
                                  ? pt.income_cents
                                  : pt.expense_cents;
                              return (
                                <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
                                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                                    {pt.period}
                                  </p>
                                  <p className="mt-0.5 font-medium text-slate-700 dark:text-slate-200">
                                    {formatCentsToBRL(cents)}
                                  </p>
                                </div>
                              );
                            }}
                          />
                          <Area
                            type="monotone"
                            dataKey="primaryReais"
                            stroke={
                              activeFilter.report_type === 'income'
                                ? '#10B981'
                                : '#EF4444'
                            }
                            fill={
                              activeFilter.report_type === 'income'
                                ? 'rgba(16,185,129,0.18)'
                                : 'rgba(239,68,68,0.18)'
                            }
                            strokeWidth={2.2}
                            dot={{ r: 3 }}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              )}

              {/* MODE 4: DETAILED TRANSACTIONS TABLE */}
              {viewMode === 'list' && (
                <div>
                  <div className="mb-3 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      Exibindo{' '}
                      <strong className="text-slate-800 dark:text-slate-200">
                        {displayedTransactions.length}
                      </strong>{' '}
                      {displayedTransactions.length === 1
                        ? 'lançamento'
                        : 'lançamentos'}
                    </span>
                  </div>

                  {displayedTransactions.length === 0 ? (
                    <div className="flex h-64 flex-col items-center justify-center gap-2 text-slate-400">
                      <List className="h-9 w-9 opacity-40" />
                      <p className="text-sm font-medium">
                        Nenhum lançamento encontrado neste filtro
                      </p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-slate-800">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-slate-200/80 bg-slate-50/80 text-xs font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                          <tr>
                            <th className="px-3.5 py-2.5">Data</th>
                            <th className="px-3.5 py-2.5">Descrição</th>
                            <th className="px-3.5 py-2.5">Categoria</th>
                            <th className="px-3.5 py-2.5">Conta / Cartão</th>
                            <th className="px-3.5 py-2.5">Situação</th>
                            <th className="px-3.5 py-2.5 text-right">Valor</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {displayedTransactions.map((tx) => {
                            const isIncome = tx.type === 'income';
                            const isExpense = tx.type === 'expense';
                            return (
                              <tr
                                key={tx.id}
                                className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                              >
                                <td className="whitespace-nowrap px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                                  {getDisplayDate(tx)}
                                </td>
                                <td className="px-3.5 py-2.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-medium text-slate-900 dark:text-slate-100">
                                      {tx.description}
                                    </span>
                                    {tx.recurrence_type === 'fixed' && (
                                      <Badge variant="outline" className="text-[10px]">
                                        Fixa
                                      </Badge>
                                    )}
                                    {tx.recurrence_type === 'installment' &&
                                      tx.installment_number &&
                                      tx.installment_total && (
                                        <Badge variant="outline" className="text-[10px]">
                                          {tx.installment_number}/{tx.installment_total}
                                        </Badge>
                                      )}
                                  </div>
                                  {tx.tags.length > 0 && (
                                    <div className="mt-1 flex flex-wrap gap-1">
                                      {tx.tags.map((tag) => (
                                        <span
                                          key={tag.id}
                                          className="rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                                          style={{
                                            backgroundColor: `${tag.color}22`,
                                            color: tag.color,
                                          }}
                                        >
                                          #{tag.name}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </td>
                                <td className="whitespace-nowrap px-3.5 py-2.5 text-xs">
                                  {tx.category_name ? (
                                    <div className="flex items-center gap-2">
                                      <span
                                        className="flex h-6 w-6 items-center justify-center rounded-full text-white"
                                        style={{
                                          backgroundColor: tx.category_color || '#64748B',
                                        }}
                                      >
                                        <CategoryIcon
                                          name={tx.category_icon || 'tag'}
                                          className="h-3.5 w-3.5"
                                        />
                                      </span>
                                      <span className="text-slate-700 dark:text-slate-200">
                                        {tx.parent_category_name
                                          ? `${tx.parent_category_name} › ${tx.category_name}`
                                          : tx.category_name}
                                      </span>
                                    </div>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                                <td className="whitespace-nowrap px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                                  {tx.credit_card_name ? (
                                    <span className="inline-flex items-center gap-1.5">
                                      <CreditCard className="h-3.5 w-3.5 text-purple-500" />
                                      {tx.credit_card_name}
                                    </span>
                                  ) : (
                                    tx.account_name ?? '—'
                                  )}
                                </td>
                                <td className="whitespace-nowrap px-3.5 py-2.5 text-xs">
                                  {tx.is_effective ? (
                                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                                      <CheckCircle2 className="h-3.5 w-3.5" />
                                      Efetivada
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                                      <Clock className="h-3.5 w-3.5" />
                                      Pendente
                                    </span>
                                  )}
                                </td>
                                <td
                                  className={cn(
                                    'whitespace-nowrap px-3.5 py-2.5 text-right font-semibold',
                                    isIncome
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : isExpense
                                        ? 'text-red-600 dark:text-red-400'
                                        : 'text-slate-700 dark:text-slate-200',
                                  )}
                                >
                                  {isExpense ? '-' : isIncome ? '+' : ''}
                                  {formatCentsToBRL(tx.amount_cents)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
