import * as React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlignLeft,
  BarChart2,
  Bookmark,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Filter,
  FolderOpen,
  Layers,
  ListFilter,
  PieChart as PieChartIcon,
  Play,
  SlidersHorizontal,
  Sparkles,
  Star,
  Tag,
  Trash2,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';

import { EmptyState } from '@/components/shared/EmptyState';
import { PageHeaderAccent } from '@/components/shared/PageHeaderAccent';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Label, Switch } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useAccounts } from '@/hooks/useAccounts';
import { useCards } from '@/hooks/useCards';
import { useCategories, useTags } from '@/hooks/useCategories';
import {
  useCreateSavedFilter,
  useDeleteSavedFilter,
  useSavedFilters,
  useUpdateSavedFilter,
} from '@/hooks/useReports';
import { type DomainKey, getDomainTheme } from '@/lib/domainTheme';
import { cn } from '@/lib/utils';
import { CategoryIcon } from '@/pages/Categories/CategoryFormDialog';
import { useAppState } from '@/stores/appStore';
import type { DateReference } from '@/types/budgets';
import type { CategoryOut } from '@/types/categories';
import { ApiError } from '@/types/common';
import type {
  ReportChartType,
  ReportFilterIn,
  ReportGroupBy,
  ReportSortBy,
  ReportStatusFilter,
  ReportType,
  SavedFilterOut,
} from '@/types/reports';
import type { RecurrenceType } from '@/types/transactions';

type ReportsTab = 'filter' | 'saved';

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function getMonthBounds(year: number, month: number): { start: string; end: string } {
  const lastDay = new Date(year, month, 0).getDate();
  return {
    start: `${year}-${pad2(month)}-01`,
    end: `${year}-${pad2(month)}-${pad2(lastDay)}`,
  };
}

function buildInitialFilter(year: number, month: number): ReportFilterIn {
  const { start, end } = getMonthBounds(year, month);
  return {
    report_type: 'expense',
    date_start: start,
    date_end: end,
    date_reference: 'due',
    status: 'all',
    include_pending: true,
    recurrence_types: [],
    sort_by: 'due_asc',
    group_by: 'category',
    chart_type: 'horizontal_bar',
    category_ids: [],
    tag_ids: [],
    account_ids: [],
    credit_card_ids: [],
    debit_only: false,
    compare_previous_period: false,
  };
}

function formatISODateBR(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

const REPORT_TYPE_OPTIONS: {
  value: ReportType;
  label: string;
  dotColor: string;
}[] = [
  { value: 'expense', label: 'Despesas', dotColor: '#EF4444' },
  { value: 'income', label: 'Receitas', dotColor: '#10B981' },
  { value: 'cashflow', label: 'Fluxo de caixa', dotColor: '#2563EB' },
  { value: 'all', label: 'Todos', dotColor: '#64748B' },
];

const DATE_REFERENCE_OPTIONS: { value: DateReference; label: string }[] = [
  { value: 'transaction', label: 'Lançamento' },
  { value: 'due', label: 'Vencimento' },
  { value: 'effective', label: 'Efetivação' },
];

const STATUS_OPTIONS: { value: ReportStatusFilter; label: string }[] = [
  { value: 'all', label: 'Todas' },
  { value: 'effective', label: 'Efetivadas' },
  { value: 'pending', label: 'Pendentes' },
];

const RECURRENCE_OPTIONS: { value: RecurrenceType; label: string }[] = [
  { value: 'fixed', label: 'Fixas' },
  { value: 'installment', label: 'Parceladas' },
  { value: 'variable', label: 'Variáveis' },
];

const SORT_OPTIONS: { value: ReportSortBy; label: string }[] = [
  { value: 'due_asc', label: 'Vencimento crescente' },
  { value: 'due_desc', label: 'Vencimento decrescente' },
  { value: 'transaction_desc', label: 'Lançamento mais recente' },
  { value: 'amount_desc', label: 'Maior valor' },
  { value: 'amount_asc', label: 'Menor valor' },
];

const GROUP_BY_OPTIONS: { value: ReportGroupBy; label: string }[] = [
  { value: 'none', label: 'Nenhum' },
  { value: 'category', label: 'Categoria' },
  { value: 'subcategory', label: 'Subcategoria' },
  { value: 'account', label: 'Conta' },
  { value: 'card', label: 'Cartão' },
  { value: 'tag', label: 'Tag' },
];

const CHART_TYPE_OPTIONS: {
  value: ReportChartType;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { value: 'horizontal_bar', label: 'Barras horizontais', icon: AlignLeft },
  { value: 'vertical_bar', label: 'Barras verticais', icon: BarChart2 },
  { value: 'donut', label: 'Donut', icon: PieChartIcon },
  { value: 'daily_evolution', label: 'Evolução diária', icon: TrendingUp },
  { value: 'monthly_evolution', label: 'Evolução mensal', icon: TrendingUp },
];

interface FlatCategoryItem {
  id: number;
  name: string;
  displayLabel: string;
  color: string;
  icon: string;
  isSub: boolean;
}

function flattenCategories(categories: CategoryOut[]): FlatCategoryItem[] {
  const result: FlatCategoryItem[] = [];
  for (const cat of categories) {
    result.push({
      id: cat.id,
      name: cat.name,
      displayLabel: cat.name,
      color: cat.color,
      icon: cat.icon,
      isSub: false,
    });
    for (const sub of cat.subcategories ?? []) {
      result.push({
        id: sub.id,
        name: sub.name,
        displayLabel: `${cat.name} › ${sub.name}`,
        color: sub.color || cat.color,
        icon: sub.icon || cat.icon,
        isSub: true,
      });
    }
  }
  return result;
}

export function ReportsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { year, month } = useAppState();

  const incomingState = location.state as { filter?: ReportFilterIn } | null;

  const [activeTab, setActiveTab] = React.useState<ReportsTab>('filter');
  const [filter, setFilter] = React.useState<ReportFilterIn>(() =>
    incomingState?.filter
      ? {
          ...buildInitialFilter(year, month),
          ...incomingState.filter,
          compare_previous_period: Boolean(
            incomingState.filter.compare_previous_period,
          ),
        }
      : buildInitialFilter(year, month),
  );

  // Hydrate when returning from ReportDetailPage with state.filter
  React.useEffect(() => {
    if (incomingState?.filter) {
      setFilter({
        ...buildInitialFilter(year, month),
        ...incomingState.filter,
        compare_previous_period: Boolean(
          incomingState.filter.compare_previous_period,
        ),
      });
      setActiveTab('filter');
    }
  }, [incomingState?.filter, month, year]);

  // Save Filter Dialog State
  const [saveDialogOpen, setSaveDialogOpen] = React.useState(false);
  const [saveName, setSaveName] = React.useState('');
  const [saveFavorite, setSaveFavorite] = React.useState(false);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<SavedFilterOut | null>(null);
  const [feedbackToast, setFeedbackToast] = React.useState<string | null>(null);

  // Fetch entity lists for multi-selects
  const categoryTypeParam =
    filter.report_type === 'expense'
      ? 'expense'
      : filter.report_type === 'income'
        ? 'income'
        : undefined;

  const { data: categoriesRaw = [] } = useCategories({
    type: categoryTypeParam,
    include_archived: false,
  });
  const { data: tags = [] } = useTags(false);
  const { data: accountsData } = useAccounts({ year, month });
  const { data: cardsData } = useCards({ year, month });

  const accounts = accountsData?.items ?? [];
  const cards = cardsData?.items ?? [];

  const flatCategories = React.useMemo(
    () => flattenCategories(categoriesRaw),
    [categoriesRaw],
  );

  // Saved Filters Hooks
  const savedFiltersQuery = useSavedFilters();
  const createSavedFilter = useCreateSavedFilter();
  const updateSavedFilter = useUpdateSavedFilter();
  const deleteSavedFilter = useDeleteSavedFilter();

  const sortedSavedFilters = React.useMemo(() => {
    const items = savedFiltersQuery.data ?? [];
    return [...items].sort((a, b) => {
      if (a.is_favorite !== b.is_favorite) return a.is_favorite ? -1 : 1;
      return b.created_at.localeCompare(a.created_at);
    });
  }, [savedFiltersQuery.data]);

  const showToast = React.useCallback((message: string) => {
    setFeedbackToast(message);
    window.setTimeout(() => {
      setFeedbackToast((prev) => (prev === message ? null : prev));
    }, 3200);
  }, []);

  const updateFilter = <K extends keyof ReportFilterIn>(
    key: K,
    value: ReportFilterIn[K],
  ) => {
    setFilter((prev) => ({ ...prev, [key]: value }));
  };

  const toggleNumberInList = (
    key: 'category_ids' | 'tag_ids' | 'account_ids' | 'credit_card_ids',
    id: number,
  ) => {
    setFilter((prev) => {
      const exists = prev[key].includes(id);
      const next = exists
        ? prev[key].filter((item) => item !== id)
        : [...prev[key], id];
      return { ...prev, [key]: next };
    });
  };

  const toggleRecurrence = (rec: RecurrenceType) => {
    setFilter((prev) => {
      const exists = prev.recurrence_types.includes(rec);
      const next = exists
        ? prev.recurrence_types.filter((item) => item !== rec)
        : [...prev.recurrence_types, rec];
      return { ...prev, recurrence_types: next };
    });
  };

  const applyPeriodShortcut = (
    preset: 'this_month' | 'last_month' | 'last_3_months' | 'this_year',
  ) => {
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth() + 1;

    if (preset === 'this_month') {
      const { start, end } = getMonthBounds(curYear, curMonth);
      setFilter((prev) => ({ ...prev, date_start: start, date_end: end }));
      return;
    }
    if (preset === 'last_month') {
      const prevDate = new Date(curYear, curMonth - 2, 1);
      const { start, end } = getMonthBounds(
        prevDate.getFullYear(),
        prevDate.getMonth() + 1,
      );
      setFilter((prev) => ({ ...prev, date_start: start, date_end: end }));
      return;
    }
    if (preset === 'last_3_months') {
      const startDate = new Date(curYear, curMonth - 3, 1);
      const endBounds = getMonthBounds(curYear, curMonth);
      const start = `${startDate.getFullYear()}-${pad2(startDate.getMonth() + 1)}-01`;
      setFilter((prev) => ({ ...prev, date_start: start, date_end: endBounds.end }));
      return;
    }
    setFilter((prev) => ({
      ...prev,
      date_start: `${curYear}-01-01`,
      date_end: `${curYear}-12-31`,
    }));
  };

  const handleRunReport = () => {
    navigate('/reports/detail', { state: { filter } });
  };

  const handleOpenSaveDialog = () => {
    setSaveError(null);
    setSaveName('');
    setSaveFavorite(false);
    setSaveDialogOpen(true);
  };

  const handleConfirmSave = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = saveName.trim();
    if (!trimmed) {
      setSaveError('Informe um nome para identificar este filtro.');
      return;
    }
    setSaveError(null);
    try {
      await createSavedFilter.mutateAsync({
        name: trimmed,
        report_type: filter.report_type,
        filter_config: filter,
        is_favorite: saveFavorite,
      });
      setSaveDialogOpen(false);
      showToast(`Filtro "${trimmed}" salvo com sucesso.`);
    } catch (err) {
      setSaveError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível salvar o filtro. Tente novamente.',
      );
    }
  };

  const handleToggleFavorite = async (item: SavedFilterOut) => {
    try {
      await updateSavedFilter.mutateAsync({
        id: item.id,
        payload: { is_favorite: !item.is_favorite },
      });
    } catch {
      // handled silently by query state
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteSavedFilter.mutateAsync(deleteTarget.id);
      showToast(`Filtro "${deleteTarget.name}" excluído.`);
      setDeleteTarget(null);
    } catch {
      // handled silently
    }
  };

  const activeReportTypeMeta =
    REPORT_TYPE_OPTIONS.find((opt) => opt.value === filter.report_type) ??
    REPORT_TYPE_OPTIONS[0];

  const activeDomain: DomainKey =
    filter.report_type === 'expense'
      ? 'expenses'
      : filter.report_type === 'income'
        ? 'income'
        : 'reports';
  const activeTheme = getDomainTheme(activeDomain);

  return (
    <div className="flex flex-col gap-5 pb-8">
      {/* Top Action Bar (faithful to desktop7.png) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-card)] px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <PageHeaderAccent domain={activeDomain} />
          <div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Relatórios Avançados
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Combine período, referência de data, agrupamentos e filtros salvos
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Assistente (Disabled - Fase 2) */}
          <button
            type="button"
            disabled
            title="Assistente de relatórios com IA disponível na Fase 2"
            className="inline-flex h-9 items-center gap-2 rounded-full border border-slate-200 bg-slate-100/80 px-3.5 text-xs font-medium text-slate-500 opacity-80 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 cursor-not-allowed"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-500" />
            <span>Assistente</span>
            <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
              Em breve — Fase 2
            </Badge>
          </button>

          {/* Primary Contextual Filtrar Pill */}
          <Button
            type="button"
            onClick={handleRunReport}
            className={cn('rounded-full px-5 font-semibold', activeTheme.cta)}
          >
            <Filter className="h-4 w-4" />
            Filtrar
          </Button>

          {/* Salvar Button */}
          <Button
            type="button"
            variant="outline"
            onClick={handleOpenSaveDialog}
            className="rounded-full px-4"
          >
            <Check className="h-4 w-4" />
            Salvar
          </Button>

          {/* Report Type Selector Pill */}
          <div className="relative flex items-center">
            <span
              className="pointer-events-none absolute left-3 h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: activeReportTypeMeta.dotColor }}
            />
            <select
              aria-label="Tipo de relatório"
              value={filter.report_type}
              onChange={(e) => {
                const nextType = e.target.value as ReportType;
                setFilter((prev) => ({
                  ...prev,
                  report_type: nextType,
                  category_ids: [],
                }));
              }}
              className="h-9 appearance-none rounded-full border border-slate-200 bg-slate-50 pl-7 pr-8 text-xs font-semibold text-slate-800 transition-colors focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:bg-slate-900 dark:[color-scheme:dark] cursor-pointer"
            >
              {REPORT_TYPE_OPTIONS.map((opt) => (
                <option
                  key={opt.value}
                  value={opt.value}
                  className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
                >
                  {opt.label}
                </option>
              ))}
            </select>
            <ListFilter className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-slate-400" />
          </div>
        </div>
      </div>

      {/* Feedback Toast */}
      {feedbackToast && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4" />
            {feedbackToast}
          </span>
          <button
            type="button"
            onClick={() => setFeedbackToast(null)}
            className="rounded p-0.5 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Tabs Card: Filtro | Filtros salvos */}
      <Card className="overflow-hidden">
        <div
          role="tablist"
          aria-label="Seções de relatórios"
          className="grid grid-cols-2 border-b border-[var(--border-hairline)]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'filter'}
            onClick={() => setActiveTab('filter')}
            className={cn(
              'relative -mb-px flex items-center justify-center gap-2 py-3.5 text-sm font-semibold transition-colors cursor-pointer',
              activeTab === 'filter'
                ? activeTheme.text
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200',
            )}
          >
            <SlidersHorizontal className="h-4 w-4" />
            Filtro
            {activeTab === 'filter' && (
              <span
                aria-hidden="true"
                className={cn('absolute inset-x-0 bottom-0 h-0.5', activeTheme.bar)}
              />
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'saved'}
            onClick={() => setActiveTab('saved')}
            className={cn(
              'relative -mb-px flex items-center justify-center gap-2 py-3.5 text-sm font-semibold transition-colors cursor-pointer',
              activeTab === 'saved'
                ? activeTheme.text
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200',
            )}
          >
            <Bookmark className="h-4 w-4" />
            Filtros salvos
            {sortedSavedFilters.length > 0 && (
              <Badge variant="secondary" className="text-[11px]">
                {sortedSavedFilters.length}
              </Badge>
            )}
            {activeTab === 'saved' && (
              <span
                aria-hidden="true"
                className={cn('absolute inset-x-0 bottom-0 h-0.5', activeTheme.bar)}
              />
            )}
          </button>
        </div>

        {/* TAB 1: FILTRO (2 columns faithful to desktop7.png) */}
        {activeTab === 'filter' && (
          <CardContent className="p-6">
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
              {/* LEFT COLUMN: Filtro Geral */}
              <div className="space-y-6">
                <div>
                  <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                    Filtro Geral
                  </p>

                  {/* Date Range */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <Label htmlFor="report-date-start" className="mb-1.5">
                        Data inicial
                      </Label>
                      <Input
                        id="report-date-start"
                        type="date"
                        value={filter.date_start}
                        onChange={(e) => updateFilter('date_start', e.target.value)}
                      />
                    </div>
                    <div>
                      <Label htmlFor="report-date-end" className="mb-1.5">
                        Data final
                      </Label>
                      <Input
                        id="report-date-end"
                        type="date"
                        value={filter.date_end}
                        onChange={(e) => updateFilter('date_end', e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Quick Period Shortcuts */}
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 inline-flex items-center gap-1 text-[11px] text-slate-400">
                      <Calendar className="h-3 w-3" />
                      Atalhos:
                    </span>
                    {(
                      [
                        { id: 'this_month', label: 'Este mês' },
                        { id: 'last_month', label: 'Mês passado' },
                        { id: 'last_3_months', label: 'Últimos 3 meses' },
                        { id: 'this_year', label: 'Este ano' },
                      ] as const
                    ).map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyPeriodShortcut(preset.id)}
                        className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Data de referência */}
                <div>
                  <Label className="mb-2">Data de referência</Label>
                  <div className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)] p-1">
                    {DATE_REFERENCE_OPTIONS.map((opt) => {
                      const active = filter.date_reference === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => updateFilter('date_reference', opt.value)}
                          className={cn(
                            'rounded-lg border py-1.5 text-xs font-semibold transition-colors cursor-pointer',
                            active
                              ? activeTheme.pillActive
                              : 'border-transparent text-slate-600 hover:bg-[var(--surface-card)]/70 dark:text-slate-300',
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Situação + Considerar previsto */}
                <div className="space-y-3">
                  <div>
                    <Label className="mb-2">Situação</Label>
                    <div className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)] p-1">
                      {STATUS_OPTIONS.map((opt) => {
                        const active = filter.status === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() =>
                              setFilter((prev) => ({
                                ...prev,
                                status: opt.value,
                                include_pending:
                                  opt.value === 'effective'
                                    ? false
                                    : opt.value === 'pending'
                                      ? true
                                      : prev.include_pending,
                              }))
                            }
                            className={cn(
                              'rounded-lg border py-1.5 text-xs font-semibold transition-colors cursor-pointer',
                              active
                                ? activeTheme.pillActive
                                : 'border-transparent text-slate-600 hover:bg-[var(--surface-card)]/70 dark:text-slate-300',
                            )}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)] px-3.5 py-2.5">
                    <div>
                      <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                        Considerar previsto
                      </span>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        Incluir lançamentos pendentes no cálculo do relatório
                      </p>
                    </div>
                    <Switch
                      id="report-include-pending"
                      checked={filter.include_pending}
                      disabled={filter.status === 'effective'}
                      onCheckedChange={(checked) =>
                        updateFilter('include_pending', checked)
                      }
                    />
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)] px-3.5 py-2.5">
                    <div>
                      <Label
                        htmlFor="report-compare-previous"
                        className="cursor-pointer text-xs font-medium text-slate-800 dark:text-slate-200"
                      >
                        Comparar com período anterior
                      </Label>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        Exibe a variação em valor e percentual em relação ao período anterior equivalente
                      </p>
                    </div>
                    <Switch
                      id="report-compare-previous"
                      checked={Boolean(filter.compare_previous_period)}
                      onCheckedChange={(checked) =>
                        updateFilter('compare_previous_period', checked)
                      }
                    />
                  </div>
                </div>

                {/* Recorrência (multi-select chips) */}
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <Label>Recorrência</Label>
                    {filter.recurrence_types.length > 0 && (
                      <button
                        type="button"
                        onClick={() => updateFilter('recurrence_types', [])}
                        className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                      >
                        Limpar (Todas)
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => updateFilter('recurrence_types', [])}
                      className={cn(
                        'rounded-full border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                        filter.recurrence_types.length === 0
                          ? activeTheme.pillActive
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
                      )}
                    >
                      Todas
                    </button>
                    {RECURRENCE_OPTIONS.map((rec) => {
                      const selected = filter.recurrence_types.includes(rec.value);
                      return (
                        <button
                          key={rec.value}
                          type="button"
                          onClick={() => toggleRecurrence(rec.value)}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                            selected
                              ? activeTheme.pillActive
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
                          )}
                        >
                          {selected && <Check className="h-3 w-3" />}
                          {rec.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Ordenar */}
                <div>
                  <Label htmlFor="report-sort-by" className="mb-1.5">
                    Ordenar
                  </Label>
                  <select
                    id="report-sort-by"
                    value={filter.sort_by}
                    onChange={(e) =>
                      updateFilter('sort_by', e.target.value as ReportSortBy)
                    }
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-xs focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]"
                  >
                    {SORT_OPTIONS.map((opt) => (
                      <option
                        key={opt.value}
                        value={opt.value}
                        className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
                      >
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* RIGHT COLUMN: Agrupamento, Gráfico e Filtros por Entidade */}
              <div className="space-y-6">
                {/* Agrupar por */}
                <div>
                  <Label className="mb-2">Agrupar por</Label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {GROUP_BY_OPTIONS.map((opt) => {
                      const active = filter.group_by === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => updateFilter('group_by', opt.value)}
                          className={cn(
                            'rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer',
                            active
                              ? activeTheme.pillActive
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800',
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Tipo de gráfico */}
                <div>
                  <Label className="mb-2">Tipo de gráfico</Label>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {CHART_TYPE_OPTIONS.map((opt) => {
                      const IconComp = opt.icon;
                      const active = filter.chart_type === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => updateFilter('chart_type', opt.value)}
                          className={cn(
                            'inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer',
                            active
                              ? activeTheme.pillActive
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800',
                          )}
                        >
                          <IconComp className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Categorias multi-select chips */}
                <div className="rounded-xl border border-slate-200/80 p-3.5 dark:border-slate-800">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                      <Layers className="h-3.5 w-3.5 text-slate-400" />
                      Categorias
                      {filter.category_ids.length > 0 && (
                        <Badge variant="destructive" className="text-[10px]">
                          {filter.category_ids.length}
                        </Badge>
                      )}
                    </span>
                    {filter.category_ids.length > 0 && (
                      <button
                        type="button"
                        onClick={() => updateFilter('category_ids', [])}
                        className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                      >
                        Todas
                      </button>
                    )}
                  </div>
                  <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto pr-1">
                    {filter.category_ids.length === 0 && (
                      <span className="inline-flex items-center rounded-full bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 dark:bg-red-950/40 dark:text-red-300">
                        Todas
                      </span>
                    )}
                    {flatCategories.map((cat) => {
                      const selected = filter.category_ids.includes(cat.id);
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => toggleNumberInList('category_ids', cat.id)}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                            selected
                              ? 'border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/50 dark:text-blue-300'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
                          )}
                        >
                          <span
                            className="flex h-4 w-4 items-center justify-center rounded-full text-white"
                            style={{ backgroundColor: cat.color || '#64748B' }}
                          >
                            <CategoryIcon name={cat.icon} className="h-2.5 w-2.5" />
                          </span>
                          <span>{cat.displayLabel}</span>
                        </button>
                      );
                    })}
                    {flatCategories.length === 0 && (
                      <span className="text-xs text-slate-400">
                        Nenhuma categoria cadastrada.
                      </span>
                    )}
                  </div>
                </div>

                {/* Tags multi-select chips */}
                <div className="rounded-xl border border-slate-200/80 p-3.5 dark:border-slate-800">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                      <Tag className="h-3.5 w-3.5 text-slate-400" />
                      Tags
                      {filter.tag_ids.length > 0 && (
                        <Badge variant="default" className="text-[10px]">
                          {filter.tag_ids.length}
                        </Badge>
                      )}
                    </span>
                    {filter.tag_ids.length > 0 && (
                      <button
                        type="button"
                        onClick={() => updateFilter('tag_ids', [])}
                        className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                      >
                        Limpar
                      </button>
                    )}
                  </div>
                  <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto pr-1">
                    {filter.tag_ids.length === 0 && (
                      <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        Nenhuma selecionada (todas)
                      </span>
                    )}
                    {tags.map((tag) => {
                      const selected = filter.tag_ids.includes(tag.id);
                      return (
                        <button
                          key={tag.id}
                          type="button"
                          onClick={() => toggleNumberInList('tag_ids', tag.id)}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                            selected
                              ? 'border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/50 dark:text-blue-300'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
                          )}
                        >
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: tag.color }}
                          />
                          {tag.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Contas multi-select chips */}
                <div className="rounded-xl border border-slate-200/80 p-3.5 dark:border-slate-800">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                      <Wallet className="h-3.5 w-3.5 text-slate-400" />
                      Contas
                      {filter.account_ids.length > 0 && (
                        <Badge variant="default" className="text-[10px]">
                          {filter.account_ids.length}
                        </Badge>
                      )}
                    </span>
                    {filter.account_ids.length > 0 && (
                      <button
                        type="button"
                        onClick={() => updateFilter('account_ids', [])}
                        className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                      >
                        Todas
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {filter.account_ids.length === 0 && (
                      <span className="inline-flex items-center rounded-full bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 dark:bg-red-950/40 dark:text-red-300">
                        Todas
                      </span>
                    )}
                    {accounts.map((acc) => {
                      const selected = filter.account_ids.includes(acc.id);
                      return (
                        <button
                          key={acc.id}
                          type="button"
                          onClick={() => toggleNumberInList('account_ids', acc.id)}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                            selected
                              ? 'border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/50 dark:text-blue-300'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
                          )}
                        >
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: acc.color }}
                          />
                          {acc.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Cartões de crédito + Checkbox Apenas despesas de débito */}
                <div className="rounded-xl border border-slate-200/80 p-3.5 dark:border-slate-800">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                      <CreditCard className="h-3.5 w-3.5 text-slate-400" />
                      Cartões de crédito
                      {filter.credit_card_ids.length > 0 && (
                        <Badge variant="default" className="text-[10px]">
                          {filter.credit_card_ids.length}
                        </Badge>
                      )}
                    </span>
                    {filter.credit_card_ids.length > 0 && (
                      <button
                        type="button"
                        onClick={() => updateFilter('credit_card_ids', [])}
                        className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                      >
                        Todos
                      </button>
                    )}
                  </div>

                  <div
                    className={cn(
                      'flex flex-wrap gap-1.5',
                      filter.debit_only && 'pointer-events-none opacity-45',
                    )}
                  >
                    {filter.credit_card_ids.length === 0 && (
                      <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
                        Todos
                      </span>
                    )}
                    {cards.map((card) => {
                      const selected = filter.credit_card_ids.includes(card.id);
                      return (
                        <button
                          key={card.id}
                          type="button"
                          onClick={() => toggleNumberInList('credit_card_ids', card.id)}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                            selected
                              ? 'border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/50 dark:text-blue-300'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
                          )}
                        >
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: card.color }}
                          />
                          {card.name}
                        </button>
                      );
                    })}
                  </div>

                  <label className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-3 text-xs font-medium text-slate-700 dark:border-slate-800 dark:text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={filter.debit_only}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setFilter((prev) => ({
                          ...prev,
                          debit_only: checked,
                          credit_card_ids: checked ? [] : prev.credit_card_ids,
                        }));
                      }}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-slate-600"
                    />
                    <span>Apenas despesas de débito</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Bottom Action Footer */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5 dark:border-slate-800">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setFilter(buildInitialFilter(year, month))}
              >
                Restaurar padrão
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleOpenSaveDialog}
                >
                  <Bookmark className="h-4 w-4" />
                  Salvar filtro
                </Button>
                <Button
                  type="button"
                  onClick={handleRunReport}
                  className={activeTheme.cta}
                >
                  <Filter className="h-4 w-4" />
                  Aplicar e gerar relatório
                </Button>
              </div>
            </div>
          </CardContent>
        )}

        {/* TAB 2: FILTROS SALVOS */}
        {activeTab === 'saved' && (
          <CardContent className="p-6">
            {savedFiltersQuery.isError && (
              <div className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50/50 p-4 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/20 dark:text-red-300">
                <AlertCircle className="h-5 w-5 shrink-0" />
                <span>Não foi possível carregar os filtros salvos.</span>
              </div>
            )}

            {savedFiltersQuery.isLoading && (
              <div className="space-y-3">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-20 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70"
                  />
                ))}
              </div>
            )}

            {!savedFiltersQuery.isLoading &&
              !savedFiltersQuery.isError &&
              sortedSavedFilters.length === 0 && (
                <EmptyState
                  domain={activeDomain}
                  icon={<FolderOpen className="h-6 w-6" />}
                  title="Nenhum filtro salvo ainda"
                  description='Configure um relatório na aba "Filtro" e clique em Salvar para reutilizá-lo com um clique.'
                  actionLabel="Configurar filtro"
                  onAction={() => setActiveTab('filter')}
                />
              )}

            {!savedFiltersQuery.isLoading && sortedSavedFilters.length > 0 && (
              <div className="space-y-3">
                {sortedSavedFilters.map((item) => {
                  const cfg = item.filter_config;
                  const typeMeta = REPORT_TYPE_OPTIONS.find(
                    (o) => o.value === (cfg.report_type ?? item.report_type),
                  );
                  const groupMeta = GROUP_BY_OPTIONS.find(
                    (o) => o.value === cfg.group_by,
                  );
                  const chartMeta = CHART_TYPE_OPTIONS.find(
                    (o) => o.value === cfg.chart_type,
                  );
                  const refMeta = DATE_REFERENCE_OPTIONS.find(
                    (o) => o.value === cfg.date_reference,
                  );

                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200/80 bg-white p-4 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/70 dark:hover:border-slate-700"
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <button
                          type="button"
                          onClick={() => handleToggleFavorite(item)}
                          title={
                            item.is_favorite
                              ? 'Remover dos favoritos'
                              : 'Marcar como favorito'
                          }
                          aria-label="Alternar favorito"
                          className="mt-0.5 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-amber-50 hover:text-amber-500 dark:hover:bg-amber-950/30 cursor-pointer"
                        >
                          <Star
                            className={cn(
                              'h-4 w-4',
                              item.is_favorite && 'fill-amber-400 text-amber-400',
                            )}
                          />
                        </button>

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {item.name}
                            </h3>
                            <Badge variant="secondary" className="gap-1.5 text-[11px]">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{
                                  backgroundColor: typeMeta?.dotColor ?? '#64748B',
                                }}
                              />
                              {typeMeta?.label ?? item.report_type}
                            </Badge>
                          </div>

                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3 w-3" />
                              {formatISODateBR(cfg.date_start)} –{' '}
                              {formatISODateBR(cfg.date_end)}
                            </span>
                            {refMeta && <span>Ref: {refMeta.label}</span>}
                            {groupMeta && <span>Agrupar: {groupMeta.label}</span>}
                            {chartMeta && <span>Gráfico: {chartMeta.label}</span>}
                            {cfg.category_ids.length > 0 && (
                              <span>{cfg.category_ids.length} categ.</span>
                            )}
                            {cfg.account_ids.length > 0 && (
                              <span>{cfg.account_ids.length} contas</span>
                            )}
                            {cfg.credit_card_ids.length > 0 && (
                              <span>{cfg.credit_card_ids.length} cartões</span>
                            )}
                            {cfg.debit_only && (
                              <Badge variant="outline" className="text-[10px]">
                                Apenas débito
                              </Badge>
                            )}
                            {cfg.compare_previous_period && (
                              <Badge variant="outline" className="text-[10px]">
                                Comparativo
                              </Badge>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant="default"
                          onClick={() =>
                            navigate('/reports/detail', {
                              state: {
                                filter: {
                                  ...buildInitialFilter(year, month),
                                  ...item.filter_config,
                                  compare_previous_period: Boolean(
                                    item.filter_config.compare_previous_period,
                                  ),
                                },
                              },
                            })
                          }
                        >
                          <Play className="h-3.5 w-3.5" />
                          Aplicar e abrir
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setFilter({
                              ...buildInitialFilter(year, month),
                              ...item.filter_config,
                              compare_previous_period: Boolean(
                                item.filter_config.compare_previous_period,
                              ),
                            });
                            setActiveTab('filter');
                            showToast(`Filtro "${item.name}" carregado no formulário.`);
                          }}
                        >
                          Carregar no formulário
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          title="Excluir filtro salvo"
                          aria-label={`Excluir ${item.name}`}
                          onClick={() => setDeleteTarget(item)}
                          className="text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        )}
      </Card>

      {/* Dialog: Salvar Filtro */}
      <Dialog
        open={saveDialogOpen}
        onOpenChange={setSaveDialogOpen}
        title="Salvar filtro de relatório"
        description="Salve a combinação atual para acessar rapidamente na aba Filtros salvos."
      >
        <form onSubmit={handleConfirmSave} className="space-y-4">
          <div>
            <Label htmlFor="saved-filter-name" className="mb-1.5">
              Nome do filtro
            </Label>
            <Input
              id="saved-filter-name"
              placeholder="Ex.: Despesas fixas do trimestre"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              autoFocus
            />
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-800/40">
            <div className="flex items-center gap-2">
              <Star
                className={cn(
                  'h-4 w-4',
                  saveFavorite ? 'fill-amber-400 text-amber-400' : 'text-slate-400',
                )}
              />
              <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                Marcar como favorito
              </span>
            </div>
            <Switch checked={saveFavorite} onCheckedChange={setSaveFavorite} />
          </div>

          {saveError && (
            <p className="text-xs font-medium text-red-600 dark:text-red-400">
              {saveError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setSaveDialogOpen(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={createSavedFilter.isPending}>
              {createSavedFilter.isPending ? 'Salvando...' : 'Salvar filtro'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Dialog: Confirmar Exclusão */}
      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Excluir filtro salvo"
        description={
          deleteTarget
            ? `Tem certeza que deseja excluir o filtro "${deleteTarget.name}"? Esta ação não pode ser desfeita.`
            : undefined
        }
      >
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setDeleteTarget(null)}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={deleteSavedFilter.isPending}
            onClick={handleConfirmDelete}
          >
            {deleteSavedFilter.isPending ? 'Excluindo...' : 'Excluir'}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
