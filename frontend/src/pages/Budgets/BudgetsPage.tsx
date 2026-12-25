import * as React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Archive,
  ArrowDown,
  ArrowUp,
  Check,
  CreditCard,
  List,
  Pencil,
  Percent,
  Plus,
  Tag,
  X,
} from 'lucide-react';

import { EmptyState } from '@/components/shared/EmptyState';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { PageHeaderAccent } from '@/components/shared/PageHeaderAccent';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, SubCard } from '@/components/ui/card';
import { useArchiveBudget, useBudgets } from '@/hooks/useBudgets';
import { useCards } from '@/hooks/useCards';
import { useTags } from '@/hooks/useCategories';
import { MONTH_NAMES_PT } from '@/lib/currency';
import { type DomainKey, getDomainTheme } from '@/lib/domainTheme';
import { cn } from '@/lib/utils';
import { BudgetFormDialog } from '@/pages/Budgets/BudgetFormDialog';
import { CategoryIcon } from '@/pages/Categories/CategoryFormDialog';
import { useAppState } from '@/stores/appStore';
import type { BudgetEvaluatedOut, BudgetType } from '@/types/budgets';
import { ApiError } from '@/types/common';

function formatPercentLabel(value: number): string {
  if (!Number.isFinite(value)) return '0%';
  const rounded = Math.round(value * 10) / 10;
  if (Number.isInteger(rounded)) {
    return `${rounded}%`;
  }
  return `${rounded.toFixed(1).replace('.', ',')}%`;
}

function getProgressBarColor(budget: BudgetEvaluatedOut): string {
  if (budget.alert_status === 'exceeded') return '#EF4444';
  if (budget.alert_status === 'warning') return '#F59E0B';
  if (budget.category_color) return budget.category_color;
  return '#10B981';
}

function formatYearMonth(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function BudgetsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { year, month, searchQuery, setSearchQuery } = useAppState();

  const [activeTab, setActiveTab] = React.useState<BudgetType>('expense');
  const [sortDir, setSortDir] = React.useState<'asc' | 'desc'>('asc');
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editingBudget, setEditingBudget] =
    React.useState<BudgetEvaluatedOut | null>(null);
  const [confirmArchiveId, setConfirmArchiveId] = React.useState<number | null>(
    null,
  );
  const [actionError, setActionError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const params = new URLSearchParams(location.search);
    const state = location.state as { openCreate?: boolean } | null;
    if (params.get('new') === '1' || state?.openCreate) {
      setEditingBudget(null);
      setDialogOpen(true);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.pathname, location.search, location.state, navigate]);

  const { data, isLoading, isError, error, refetch } = useBudgets({
    year,
    month,
    budget_type: activeTab,
  });

  const { data: tags = [] } = useTags(false);
  const { data: cardsData } = useCards({
    year,
    month,
    include_archived: false,
  });

  const archiveMutation = useArchiveBudget();

  const tagMap = React.useMemo(
    () => new Map(tags.map((t) => [t.id, t.name])),
    [tags],
  );
  const cardMap = React.useMemo(
    () => new Map((cardsData?.items ?? []).map((c) => [c.id, c.name])),
    [cardsData?.items],
  );

  const trimmedSearch = searchQuery.trim();
  const normalizedSearch = trimmedSearch.toLowerCase();

  const sortedItems = React.useMemo(() => {
    const rawItems = data?.items ?? [];
    const filtered = normalizedSearch
      ? rawItems.filter((item) =>
          item.name.toLowerCase().includes(normalizedSearch),
        )
      : rawItems;

    return [...filtered].sort((a, b) => {
      if (a.scope === 'general' && b.scope !== 'general') return -1;
      if (b.scope === 'general' && a.scope !== 'general') return 1;
      const cmp = a.name.localeCompare(b.name, 'pt-BR', {
        sensitivity: 'base',
      });
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [data?.items, normalizedSearch, sortDir]);

  const todayMarkerPercent = data?.today_marker_percent ?? null;
  const currentYearMonth = formatYearMonth(year, month);
  const currentMonthBR = `${String(month).padStart(2, '0')}/${year}`;
  const monthLabel = `${MONTH_NAMES_PT[month - 1] ?? ''} de ${year}`;

  const activeDomain: DomainKey =
    activeTab === 'expense' ? 'expenses' : 'income';
  const theme = getDomainTheme(activeDomain);
  const expensesTheme = getDomainTheme('expenses');
  const incomeTheme = getDomainTheme('income');

  const summaryMetrics = React.useMemo(() => {
    if (sortedItems.length === 0) return null;
    const generalBudget = sortedItems.find((b) => b.scope === 'general');
    if (generalBudget) {
      return {
        isGeneral: true,
        limitCents: generalBudget.limit_cents,
        spentTotalCents: generalBudget.spent_total_cents,
        spentEffectiveCents: generalBudget.spent_effective_cents,
        currentBalanceCents: generalBudget.current_balance_cents,
        projectedBalanceCents: generalBudget.projected_balance_cents,
        utilizationPercent: generalBudget.utilization_percent,
      };
    }

    const totals = sortedItems.reduce(
      (acc, item) => ({
        limitCents: acc.limitCents + item.limit_cents,
        spentTotalCents: acc.spentTotalCents + item.spent_total_cents,
        spentEffectiveCents: acc.spentEffectiveCents + item.spent_effective_cents,
        currentBalanceCents: acc.currentBalanceCents + item.current_balance_cents,
        projectedBalanceCents:
          acc.projectedBalanceCents + item.projected_balance_cents,
      }),
      {
        limitCents: 0,
        spentTotalCents: 0,
        spentEffectiveCents: 0,
        currentBalanceCents: 0,
        projectedBalanceCents: 0,
      },
    );

    const utilizationPercent =
      totals.limitCents > 0
        ? (totals.spentTotalCents / totals.limitCents) * 100
        : 0;

    return {
      isGeneral: false,
      ...totals,
      utilizationPercent,
    };
  }, [sortedItems]);

  const handleCreate = () => {
    setActionError(null);
    setConfirmArchiveId(null);
    setEditingBudget(null);
    setDialogOpen(true);
  };

  const handleEdit = (budget: BudgetEvaluatedOut) => {
    setActionError(null);
    setConfirmArchiveId(null);
    setEditingBudget(budget);
    setDialogOpen(true);
  };

  const handleConfirmArchive = async (budget: BudgetEvaluatedOut) => {
    setActionError(null);
    try {
      await archiveMutation.mutateAsync({
        id: budget.id,
        payload: { archived_from_month: currentYearMonth },
      });
      setConfirmArchiveId(null);
    } catch (err) {
      if (err instanceof ApiError) {
        setActionError(err.message);
      } else {
        setActionError('Não foi possível arquivar o orçamento.');
      }
    }
  };

  const handleOpenTransactions = (budget: BudgetEvaluatedOut) => {
    const params = new URLSearchParams();
    params.set('type', budget.budget_type);
    if (budget.category_id !== null) {
      params.set('category_id', String(budget.category_id));
    }
    navigate(`/transactions?${params.toString()}`);
  };

  const getFiltersTooltip = (budget: BudgetEvaluatedOut): string => {
    const parts: string[] = [];
    if (budget.tag_ids.length > 0) {
      const names = budget.tag_ids
        .map((id) => tagMap.get(id) ?? `Tag #${id}`)
        .join(', ');
      parts.push(`Tags: ${names}`);
    }
    if (budget.credit_card_ids.length > 0) {
      const names = budget.credit_card_ids
        .map((id) => cardMap.get(id) ?? `Cartão #${id}`)
        .join(', ');
      parts.push(`Cartões: ${names}`);
    }
    return parts.join(' · ');
  };

  return (
    <div className="flex min-h-full flex-col gap-4">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-stretch gap-3">
          <PageHeaderAccent domain={activeDomain} />
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Orçamentos
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Planejamento e acompanhamento mensal — {monthLabel}
              {data
                ? ` · ${sortedItems.length} ${sortedItems.length === 1 ? 'orçamento' : 'orçamentos'}`
                : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {trimmedSearch && (
            <Badge variant="secondary" className="gap-1.5 py-1 pr-1.5">
              <span>Busca: &ldquo;{trimmedSearch}&rdquo;</span>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="rounded-full p-0.5 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                aria-label="Limpar busca"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}

          <Button onClick={handleCreate} className={theme.cta}>
            <Plus className="h-4 w-4" />
            Novo orçamento
          </Button>
        </div>
      </div>

      {/* Resumo superior do período */}
      {!isError && !isLoading && summaryMetrics && (
        <Card className="p-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <SubCard className="flex flex-col justify-between gap-1">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                {summaryMetrics.isGeneral
                  ? 'Limite geral'
                  : 'Limite somado'}
              </span>
              <MoneyValue
                cents={summaryMetrics.limitCents}
                size="lg"
                tone="default"
              />
              <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
                Utilização: {formatPercentLabel(summaryMetrics.utilizationPercent)}
              </span>
            </SubCard>

            <SubCard className="flex flex-col justify-between gap-1">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                {activeTab === 'expense' ? 'Gasto no período' : 'Recebido no período'}
              </span>
              <MoneyValue
                cents={summaryMetrics.spentTotalCents}
                size="lg"
                tone={activeTab === 'expense' ? 'expense' : 'income'}
              />
              <span className="text-[11px] text-[var(--text-secondary)]">
                Efetivado:{' '}
                <MoneyValue
                  cents={summaryMetrics.spentEffectiveCents}
                  size="xs"
                  tone="muted"
                  className="text-[11px]"
                />
              </span>
            </SubCard>

            <SubCard className="flex flex-col justify-between gap-1">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Restante atual
              </span>
              <MoneyValue
                cents={summaryMetrics.currentBalanceCents}
                size="lg"
                tone="auto"
              />
              <span className="text-[11px] text-[var(--text-secondary)]">
                Considerando lançamentos efetivados
              </span>
            </SubCard>

            <SubCard className="flex flex-col justify-between gap-1">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Saldo previsto
              </span>
              <MoneyValue
                cents={summaryMetrics.projectedBalanceCents}
                size="lg"
                tone="auto"
              />
              <span className="text-[11px] text-[var(--text-secondary)]">
                Considerando efetivados e pendentes
              </span>
            </SubCard>
          </div>
        </Card>
      )}

      {actionError && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="rounded p-1 hover:bg-red-100 dark:hover:bg-red-900/50 cursor-pointer"
            aria-label="Fechar aviso"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Container principal com Abas Despesas / Receitas */}
      <Card className="flex-1 overflow-hidden">
        {/* Abas superiores limpas com acento contextual */}
        <div
          role="tablist"
          aria-label="Tipo de orçamento"
          className="grid grid-cols-2 border-b border-[var(--border-hairline)] bg-[var(--surface-card)]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'expense'}
            onClick={() => {
              setActiveTab('expense');
              setConfirmArchiveId(null);
            }}
            className={cn(
              'relative py-3.5 text-center text-sm font-medium transition-colors cursor-pointer',
              activeTab === 'expense'
                ? cn(expensesTheme.text, 'bg-red-500/8 dark:bg-red-400/10')
                : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200',
            )}
          >
            Despesas
            {activeTab === 'expense' && (
              <span
                className={cn(
                  'absolute inset-x-0 bottom-0 h-0.5',
                  expensesTheme.bar,
                )}
              />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'income'}
            onClick={() => {
              setActiveTab('income');
              setConfirmArchiveId(null);
            }}
            className={cn(
              'relative py-3.5 text-center text-sm font-medium transition-colors cursor-pointer',
              activeTab === 'income'
                ? cn(incomeTheme.text, 'bg-emerald-500/8 dark:bg-emerald-400/10')
                : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200',
            )}
          >
            Receitas
            {activeTab === 'income' && (
              <span
                className={cn(
                  'absolute inset-x-0 bottom-0 h-0.5',
                  incomeTheme.bar,
                )}
              />
            )}
          </button>
        </div>

        {/* Conteúdo da tabela */}
        {isError ? (
          <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
            <AlertCircle className="h-8 w-8 text-red-500" />
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Erro ao carregar orçamentos
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {error instanceof Error
                  ? error.message
                  : 'Verifique a conexão com o servidor local.'}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              Tentar novamente
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400">
                  <th className="px-5 py-3.5 text-left font-medium">
                    <button
                      type="button"
                      onClick={() =>
                        setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
                      }
                      className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100 cursor-pointer"
                    >
                      <span>Descrição</span>
                      {sortDir === 'asc' ? (
                        <ArrowUp className="h-3.5 w-3.5 text-slate-400" />
                      ) : (
                        <ArrowDown className="h-3.5 w-3.5 text-slate-400" />
                      )}
                    </button>
                  </th>
                  <th className="px-4 py-3.5 text-right font-medium">
                    Orçamento
                  </th>
                  <th className="px-4 py-3.5 text-right font-medium">
                    {activeTab === 'expense' ? 'Despesas' : 'Receitas'}
                  </th>
                  <th className="px-4 py-3.5 text-right font-medium">
                    Saldo atual
                  </th>
                  <th className="w-[240px] px-5 py-3.5 text-center font-medium">
                    <div className="inline-flex items-center gap-2">
                      <span>Utilização</span>
                      {todayMarkerPercent !== null && (
                        <span
                          className="inline-flex items-center gap-1 rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                          title={`Posição atual no mês: ${formatPercentLabel(todayMarkerPercent)}`}
                        >
                          <span className="h-2.5 border-l border-dashed border-slate-600 dark:border-slate-300" />
                          Hoje
                        </span>
                      )}
                    </div>
                  </th>
                  <th className="px-4 py-3.5 text-right font-medium">
                    Saldo previsto
                  </th>
                  <th className="px-5 py-3.5 text-right font-medium">Ações</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {isLoading ? (
                  Array.from({ length: 4 }).map((_, idx) => (
                    <tr key={idx} className="animate-pulse">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <div className="h-8 w-8 rounded-full bg-slate-200 dark:bg-slate-800" />
                          <div className="h-4 w-36 rounded bg-slate-200 dark:bg-slate-800" />
                        </div>
                      </td>
                      <td className="px-4 py-4 text-right">
                        <div className="ml-auto h-4 w-20 rounded bg-slate-100 dark:bg-slate-800/70" />
                      </td>
                      <td className="px-4 py-4 text-right">
                        <div className="ml-auto h-4 w-20 rounded bg-slate-100 dark:bg-slate-800/70" />
                      </td>
                      <td className="px-4 py-4 text-right">
                        <div className="ml-auto h-4 w-20 rounded bg-slate-100 dark:bg-slate-800/70" />
                      </td>
                      <td className="px-5 py-4">
                        <div className="mx-auto h-2.5 w-44 rounded-full bg-slate-100 dark:bg-slate-800/70" />
                      </td>
                      <td className="px-4 py-4 text-right">
                        <div className="ml-auto h-4 w-20 rounded bg-slate-100 dark:bg-slate-800/70" />
                      </td>
                      <td className="px-5 py-4 text-right">
                        <div className="ml-auto h-4 w-16 rounded bg-slate-100 dark:bg-slate-800/70" />
                      </td>
                    </tr>
                  ))
                ) : sortedItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-0">
                      <EmptyState
                        domain={activeDomain}
                        icon={<Percent className="h-5 w-5" />}
                        title={
                          trimmedSearch
                            ? 'Nenhum orçamento encontrado para a busca'
                            : activeTab === 'expense'
                              ? 'Nenhum orçamento de despesas neste mês'
                              : 'Nenhum orçamento de receitas neste mês'
                        }
                        description={
                          trimmedSearch
                            ? 'Tente outro termo ou limpe o filtro de pesquisa.'
                            : 'Crie um orçamento geral ou por categoria para acompanhar seus gastos e metas mensais.'
                        }
                        actionLabel={
                          trimmedSearch ? 'Limpar busca' : '+ Novo orçamento'
                        }
                        onAction={
                          trimmedSearch
                            ? () => setSearchQuery('')
                            : handleCreate
                        }
                      />
                    </td>
                  </tr>
                ) : (
                  sortedItems.map((budget, index) => {
                    const isGeneral = budget.scope === 'general';
                    const barColor = getProgressBarColor(budget);
                    const clampedFillPercent = Math.min(
                      100,
                      Math.max(0, budget.utilization_percent),
                    );
                    const clampedTodayPercent =
                      todayMarkerPercent !== null
                        ? Math.min(100, Math.max(0, todayMarkerPercent))
                        : null;
                    const hasExtraFilters =
                      budget.tag_ids.length > 0 ||
                      budget.credit_card_ids.length > 0;
                    const isConfirmingArchive = confirmArchiveId === budget.id;
                    const hasPendingDiff =
                      budget.spent_effective_cents !== budget.spent_total_cents;

                    const iconBgColor = isGeneral
                      ? budget.budget_type === 'expense'
                        ? '#DC2626'
                        : '#10B981'
                      : budget.category_color ||
                        (budget.budget_type === 'expense'
                          ? '#F59E0B'
                          : '#10B981');

                    return (
                      <tr
                        key={budget.id}
                        className={cn(
                          'group transition-colors',
                          isGeneral
                            ? 'bg-slate-50/80 hover:bg-slate-100/80 dark:bg-slate-800/40 dark:hover:bg-slate-800/70'
                            : 'hover:bg-slate-50/90 dark:hover:bg-slate-800/30',
                        )}
                      >
                        {/* Descrição */}
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <div
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white shadow-xs"
                              style={{ backgroundColor: iconBgColor }}
                            >
                              {isGeneral ? (
                                <Percent className="h-4 w-4" />
                              ) : (
                                <CategoryIcon
                                  name={budget.category_icon || 'tag'}
                                  className="h-4 w-4"
                                />
                              )}
                            </div>

                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              <span
                                className={cn(
                                  'truncate text-slate-900 dark:text-slate-100',
                                  isGeneral ? 'font-semibold' : 'font-medium',
                                )}
                              >
                                {budget.name}
                              </span>

                              {isGeneral && (
                                <Badge
                                  variant="secondary"
                                  className="shrink-0 text-[10px]"
                                >
                                  Geral
                                </Badge>
                              )}

                              {budget.period_type === 'custom' && (
                                <Badge
                                  variant="outline"
                                  className="shrink-0 text-[10px] font-normal text-slate-500 dark:text-slate-400"
                                >
                                  Customizado
                                </Badge>
                              )}

                              {budget.include_in_forecast && (
                                <Badge
                                  variant="outline"
                                  className="shrink-0 border-blue-200 bg-blue-50/70 text-[10px] font-normal text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300"
                                  title="Considerado no saldo previsto"
                                >
                                  Previsto
                                </Badge>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Orçamento */}
                        <td className="px-4 py-3.5 text-right">
                          <MoneyValue
                            cents={budget.limit_cents}
                            size="sm"
                            tone="default"
                          />
                        </td>

                        {/* Despesas / Receitas */}
                        <td className="px-4 py-3.5 text-right">
                          <div>
                            <MoneyValue
                              cents={budget.spent_total_cents}
                              size="sm"
                              tone="default"
                            />
                          </div>
                          {hasPendingDiff && (
                            <div
                              className="mt-0.5 text-[11px] text-[var(--text-secondary)]"
                              title="Valor efetivado no período"
                            >
                              Efet.:{' '}
                              <MoneyValue
                                cents={budget.spent_effective_cents}
                                size="xs"
                                tone="muted"
                                className="text-[11px]"
                              />
                            </div>
                          )}
                        </td>

                        {/* Saldo atual */}
                        <td className="px-4 py-3.5 text-right">
                          <MoneyValue
                            cents={budget.current_balance_cents}
                            size="sm"
                            tone={
                              budget.current_balance_cents === 0
                                ? 'muted'
                                : 'auto'
                            }
                          />
                        </td>

                        {/* Utilização (barra + marcador Hoje + %) */}
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <div
                              className="relative h-2 flex-1 rounded-full"
                              style={{ backgroundColor: `${barColor}24` }}
                              title={`Utilização: ${formatPercentLabel(budget.utilization_percent)} (alerta em ${budget.alert_threshold_percent}%)`}
                            >
                              <div
                                className="h-full rounded-full transition-all duration-300"
                                style={{
                                  width: `${clampedFillPercent}%`,
                                  backgroundColor: barColor,
                                }}
                              />

                              {clampedTodayPercent !== null && (
                                <div
                                  className="pointer-events-none absolute -top-1.5 -bottom-1.5 z-10 border-l-[1.5px] border-dashed border-slate-600/80 dark:border-slate-300/80"
                                  style={{ left: `${clampedTodayPercent}%` }}
                                  title={`Hoje (${formatPercentLabel(clampedTodayPercent)} do mês)`}
                                >
                                  {index === 0 && (
                                    <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 rounded bg-slate-700 px-1 py-px text-[9px] leading-none font-medium text-white shadow-xs dark:bg-slate-200 dark:text-slate-900">
                                      Hoje
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>

                            <span
                              className={cn(
                                'w-11 shrink-0 text-right text-xs font-medium tabular-nums',
                                budget.alert_status === 'exceeded'
                                  ? 'text-red-600 dark:text-red-400'
                                  : budget.alert_status === 'warning'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-slate-600 dark:text-slate-300',
                              )}
                            >
                              {formatPercentLabel(budget.utilization_percent)}
                            </span>
                          </div>
                        </td>

                        {/* Saldo previsto */}
                        <td className="px-4 py-3.5 text-right">
                          <MoneyValue
                            cents={budget.projected_balance_cents}
                            size="sm"
                            tone={
                              budget.projected_balance_cents === 0
                                ? 'muted'
                                : 'auto'
                            }
                          />
                        </td>

                        {/* Ações */}
                        <td className="px-5 py-3.5 text-right">
                          {isConfirmingArchive ? (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <span
                                className="text-[11px] font-medium text-amber-700 dark:text-amber-300"
                                title={`Arquivar a partir de ${currentMonthBR}, preservando o histórico anterior`}
                              >
                                Arquivar ({currentMonthBR})?
                              </span>
                              <Button
                                type="button"
                                variant="destructive"
                                size="icon-sm"
                                disabled={archiveMutation.isPending}
                                onClick={() => handleConfirmArchive(budget)}
                                title="Confirmar arquivamento"
                                aria-label={`Confirmar arquivamento de ${budget.name}`}
                              >
                                <Check className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                disabled={archiveMutation.isPending}
                                onClick={() => setConfirmArchiveId(null)}
                                title="Cancelar"
                                aria-label="Cancelar arquivamento"
                              >
                                <X className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center justify-end gap-1">
                              {hasExtraFilters && (
                                <span
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 dark:text-slate-500"
                                  title={getFiltersTooltip(budget)}
                                  aria-label={getFiltersTooltip(budget)}
                                >
                                  {budget.tag_ids.length > 0 ? (
                                    <Tag className="h-3.5 w-3.5" />
                                  ) : (
                                    <CreditCard className="h-3.5 w-3.5" />
                                  )}
                                </span>
                              )}

                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => handleOpenTransactions(budget)}
                                title="Ver lançamentos relacionados"
                                aria-label={`Ver lançamentos de ${budget.name}`}
                              >
                                <List className="h-3.5 w-3.5" />
                              </Button>

                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => handleEdit(budget)}
                                title="Editar orçamento"
                                aria-label={`Editar ${budget.name}`}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>

                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => setConfirmArchiveId(budget.id)}
                                disabled={archiveMutation.isPending}
                                title={`Arquivar a partir de ${currentMonthBR}`}
                                aria-label={`Arquivar ${budget.name}`}
                              >
                                <Archive className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <BudgetFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        budget={editingBudget}
        defaultBudgetType={activeTab}
        year={year}
        month={month}
      />
    </div>
  );
}
