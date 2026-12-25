import * as React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Archive,
  Calendar,
  CheckCircle2,
  History,
  Landmark,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Target,
  Trash2,
  X,
} from 'lucide-react';

import { CircularProgressRing } from '@/components/shared/CircularProgressRing';
import { EmptyState } from '@/components/shared/EmptyState';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { PageHeaderAccent } from '@/components/shared/PageHeaderAccent';
import { useToast } from '@/components/shared/ToastProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, SubCard } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  useDeleteGoal,
  useGoals,
  useUpdateGoalStatus,
} from '@/hooks/useGoals';
import { formatPercentBR } from '@/lib/currency';
import { getDomainTheme } from '@/lib/domainTheme';
import {
  formatDaysRemainingInfo,
  formatGoalDateBR,
} from '@/lib/goalUtils';
import { cn } from '@/lib/utils';
import { CategoryIcon } from '@/pages/Categories/CategoryFormDialog';
import { GoalContributionDialog } from '@/pages/Goals/GoalContributionDialog';
import { GoalFormDialog } from '@/pages/Goals/GoalFormDialog';
import { GoalHistoryDrawer } from '@/pages/Goals/GoalHistoryDrawer';
import { useAppState } from '@/stores/appStore';
import { ApiError } from '@/types/common';
import type {
  GoalContributionKind,
  GoalOut,
  GoalSortBy,
  GoalStatus,
} from '@/types/goals';

const STATUS_TABS: Array<{ value: GoalStatus; label: string }> = [
  { value: 'active', label: 'Em andamento' },
  { value: 'completed', label: 'Realizados' },
  { value: 'archived', label: 'Arquivados' },
];

const SORT_OPTIONS: Array<{ value: GoalSortBy; label: string }> = [
  { value: 'target_date', label: 'Prazo mais próximo' },
  { value: 'progress', label: 'Maior progresso' },
  { value: 'target_cents', label: 'Maior meta' },
  { value: 'name', label: 'Nome (A–Z)' },
  { value: 'recent', label: 'Mais recentes' },
];

const OPTION_CLASS =
  'bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100';

function GoalsSkeleton() {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {[0, 1, 2, 3].map((idx) => (
          <SubCard key={idx} className="space-y-2.5 p-4">
            <div className="h-3 w-24 animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
            <div className="h-6 w-28 animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
          </SubCard>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((idx) => (
          <Card key={idx} className="space-y-4 p-5">
            <div className="flex items-center gap-3">
              <div className="h-11 w-11 animate-pulse rounded-full bg-slate-200 dark:bg-slate-800" />
              <div className="space-y-2">
                <div className="h-4 w-36 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-3 w-24 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
              </div>
            </div>
            <div className="h-24 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/80" />
            <div className="flex items-center gap-4">
              <div className="h-[76px] w-[76px] animate-pulse rounded-full bg-slate-200 dark:bg-slate-800" />
              <div className="space-y-2">
                <div className="h-5 w-28 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-3 w-20 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function GoalsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { privacyMode, showPercentagesInPrivacy } = useAppState();
  const hidePercent = privacyMode && !showPercentagesInPrivacy;
  const { toast } = useToast();
  const goalsTheme = getDomainTheme('goals');

  const [statusTab, setStatusTab] = React.useState<GoalStatus>('active');
  const [sortBy, setSortBy] = React.useState<GoalSortBy>('target_date');
  const [search, setSearch] = React.useState('');

  const [formOpen, setFormOpen] = React.useState(false);
  const [editingGoal, setEditingGoal] = React.useState<GoalOut | null>(null);

  const [contributionOpen, setContributionOpen] = React.useState(false);
  const [contributionGoal, setContributionGoal] =
    React.useState<GoalOut | null>(null);
  const [contributionKind, setContributionKind] =
    React.useState<GoalContributionKind>('deposit');

  const [historyGoalId, setHistoryGoalId] = React.useState<number | null>(null);
  const [historyOpen, setHistoryOpen] = React.useState(false);

  const [deletingGoal, setDeletingGoal] = React.useState<GoalOut | null>(null);
  const [busyStatusGoalId, setBusyStatusGoalId] = React.useState<number | null>(
    null,
  );

  // Suporte a ?new=1 (Command Palette e Dashboard)
  React.useEffect(() => {
    const params = new URLSearchParams(location.search);
    const state = location.state as { openCreate?: boolean } | null;
    if (params.get('new') === '1' || state?.openCreate) {
      setEditingGoal(null);
      setFormOpen(true);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.pathname, location.search, location.state, navigate]);

  const trimmedSearch = search.trim();
  const { data, isLoading, isFetching, isError, error, refetch } = useGoals({
    status: statusTab,
    sort_by: sortBy,
    search: trimmedSearch || undefined,
  });

  const updateStatusMutation = useUpdateGoalStatus();
  const deleteGoalMutation = useDeleteGoal();

  const items = data?.items ?? [];
  const summary = data?.summary ?? {
    active_count: 0,
    completed_count: 0,
    archived_count: 0,
    total_target_cents: 0,
    total_current_cents: 0,
    total_remaining_cents: 0,
    overall_progress_percent: 0,
  };

  const getTabCount = (tab: GoalStatus): number => {
    switch (tab) {
      case 'active':
        return summary.active_count;
      case 'completed':
        return summary.completed_count;
      case 'archived':
        return summary.archived_count;
    }
  };

  const handleOpenCreate = () => {
    setEditingGoal(null);
    setFormOpen(true);
  };

  const handleOpenEdit = (goal: GoalOut) => {
    setEditingGoal(goal);
    setFormOpen(true);
  };

  const handleOpenContribution = (
    goal: GoalOut,
    kind: GoalContributionKind = 'deposit',
  ) => {
    setContributionGoal(goal);
    setContributionKind(kind);
    setContributionOpen(true);
  };

  const handleOpenHistory = (goal: GoalOut) => {
    setHistoryGoalId(goal.id);
    setHistoryOpen(true);
  };

  const handleStatusChange = async (goal: GoalOut, nextStatus: GoalStatus) => {
    setBusyStatusGoalId(goal.id);
    try {
      await updateStatusMutation.mutateAsync({
        id: goal.id,
        payload: { status: nextStatus },
      });
      const actionLabel =
        nextStatus === 'archived'
          ? 'arquivado'
          : nextStatus === 'active'
            ? 'reaberto'
            : 'marcado como realizado';
      toast.success(
        'Status atualizado',
        `"${goal.name}" foi ${actionLabel}.`,
      );
    } catch (err) {
      toast.error(
        'Erro ao atualizar status',
        err instanceof ApiError
          ? err.message
          : 'Não foi possível alterar o status do objetivo.',
      );
    } finally {
      setBusyStatusGoalId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingGoal) return;
    try {
      const targetName = deletingGoal.name;
      await deleteGoalMutation.mutateAsync(deletingGoal.id);
      if (historyGoalId === deletingGoal.id) {
        setHistoryOpen(false);
        setHistoryGoalId(null);
      }
      setDeletingGoal(null);
      toast.success(
        'Objetivo excluído',
        `"${targetName}" foi removido. Lançamentos bancários vinculados foram mantidos.`,
      );
    } catch (err) {
      toast.error(
        'Erro ao excluir objetivo',
        err instanceof ApiError
          ? err.message
          : 'Não foi possível excluir este objetivo.',
      );
    }
  };

  const clampedOverallProgress = Math.min(
    100,
    Math.max(0, summary.overall_progress_percent),
  );

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-5">
      {/* Header da página */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <PageHeaderAccent domain="goals" />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                Objetivos
              </h1>
              {isFetching && !isLoading && (
                <RefreshCw
                  className="h-3.5 w-3.5 animate-spin text-slate-400 dark:text-slate-500"
                  aria-label="Atualizando objetivos"
                />
              )}
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Planeje reservas, sonhos e metas financeiras com aportes
              recorrentes.
            </p>
          </div>
        </div>

        <Button
          type="button"
          onClick={handleOpenCreate}
          className={goalsTheme.cta}
        >
          <Plus className="h-4 w-4" />
          Novo objetivo
        </Button>
      </div>

      {/* Faixa superior de 4 KPIs */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <SubCard className="flex flex-col justify-between gap-1.5 bg-[var(--surface-card)] p-4">
          <span className="text-xs font-medium text-[var(--text-secondary)]">
            Objetivos ativos
          </span>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-semibold tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
              {summary.active_count}
            </span>
            {summary.completed_count > 0 && (
              <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                {summary.completed_count}{' '}
                {summary.completed_count === 1 ? 'realizado' : 'realizados'}
              </span>
            )}
          </div>
        </SubCard>

        <SubCard className="flex flex-col justify-between gap-1.5 bg-[var(--surface-card)] p-4">
          <span className="text-xs font-medium text-[var(--text-secondary)]">
            Total acumulado
          </span>
          <MoneyValue
            cents={summary.total_current_cents}
            size="lg"
            tone="default"
          />
        </SubCard>

        <SubCard className="flex flex-col justify-between gap-1.5 bg-[var(--surface-card)] p-4">
          <span className="text-xs font-medium text-[var(--text-secondary)]">
            Meta total
          </span>
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
            <MoneyValue cents={summary.total_target_cents} size="lg" />
            {summary.total_remaining_cents > 0 && (
              <span className="inline-flex items-baseline gap-1 text-[11px] text-[var(--text-secondary)]">
                <span>faltam</span>
                <MoneyValue
                  cents={summary.total_remaining_cents}
                  size="xs"
                  tone="muted"
                  className="text-[11px]"
                />
              </span>
            )}
          </div>
        </SubCard>

        <SubCard className="flex flex-col justify-between gap-2 bg-[var(--surface-card)] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              Progresso geral
            </span>
            <span className="text-lg font-semibold tabular-nums text-amber-700 dark:text-amber-300">
              {hidePercent
                ? '••%'
                : formatPercentBR(summary.overall_progress_percent)}
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700/80">
            <div
              className="h-full rounded-full bg-[#DF9A26] transition-[width] duration-500 ease-out dark:bg-amber-400"
              style={{ width: `${clampedOverallProgress}%` }}
            />
          </div>
        </SubCard>
      </div>

      {/* Barra de controles: Abas + Busca + Ordenação */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Abas de status */}
        <div
          role="tablist"
          aria-label="Filtrar objetivos por status"
          className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] p-1"
        >
          {STATUS_TABS.map((tab) => {
            const active = statusTab === tab.value;
            const count = getTabCount(tab.value);
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStatusTab(tab.value)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                  active
                    ? goalsTheme.pillActive
                    : 'border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100',
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn(
                    'inline-flex min-w-[18px] items-center justify-center rounded-full px-1.5 py-0.2 text-[10px] font-semibold tabular-nums',
                    active
                      ? 'bg-amber-600/15 text-amber-800 dark:bg-amber-400/20 dark:text-amber-200'
                      : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Busca rápida e Ordenação */}
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="relative min-w-[200px] flex-1 sm:w-60 sm:flex-initial">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <Input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar objetivos..."
              aria-label="Buscar objetivos"
              className="h-9 pl-8 pr-8 text-xs"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Limpar busca"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <select
            aria-label="Ordenar objetivos"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as GoalSortBy)}
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark] cursor-pointer"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value} className={OPTION_CLASS}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Conteúdo principal */}
      {isLoading ? (
        <GoalsSkeleton />
      ) : isError ? (
        <Card className="p-8">
          <div className="flex flex-col items-center justify-center gap-3 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400">
              <AlertCircle className="h-5 w-5" />
            </span>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Não foi possível carregar os objetivos
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                {error instanceof ApiError
                  ? error.message
                  : 'Verifique a conexão e tente novamente.'}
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
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            domain="goals"
            icon={<Target className="h-5 w-5" />}
            title={
              trimmedSearch
                ? 'Nenhum objetivo encontrado'
                : statusTab === 'active'
                  ? 'Nenhum objetivo em andamento'
                  : statusTab === 'completed'
                    ? 'Nenhum objetivo realizado ainda'
                    : 'Nenhum objetivo arquivado'
            }
            description={
              trimmedSearch
                ? `Não encontramos objetivos correspondentes a "${trimmedSearch}".`
                : statusTab === 'active'
                  ? 'Crie seu primeiro objetivo financeiro para acompanhar reservas, viagens ou grandes conquistas.'
                  : statusTab === 'completed'
                    ? 'Quando você atingir 100% de uma meta, ela aparecerá automaticamente aqui.'
                    : 'Objetivos arquivados ficam guardados aqui caso queira reabri-los no futuro.'
            }
            actionLabel={
              trimmedSearch
                ? 'Limpar busca'
                : statusTab === 'active'
                  ? '+ Novo objetivo'
                  : undefined
            }
            onAction={
              trimmedSearch
                ? () => setSearch('')
                : statusTab === 'active'
                  ? handleOpenCreate
                  : undefined
            }
          />
        </Card>
      ) : (
        <div
          className={cn(
            'grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3 transition-opacity',
            isFetching && 'opacity-85',
          )}
        >
          {items.map((goal) => {
            const daysInfo = formatDaysRemainingInfo(goal.days_remaining);
            const isOverdue =
              goal.status === 'active' && daysInfo?.tone === 'overdue';
            const isBusyStatus = busyStatusGoalId === goal.id;
            const goalColor = goal.color || '#DF9A26';

            return (
              <Card
                key={goal.id}
                className="flex flex-col justify-between overflow-hidden transition-colors hover:border-slate-300 dark:hover:border-slate-700"
              >
                <div className="space-y-4 p-5">
                  {/* Topo: Avatar + Nome + Badges */}
                  <div className="flex items-start gap-3">
                    <span
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white shadow-xs ring-2 ring-black/5 dark:ring-white/10"
                      style={{ backgroundColor: goalColor }}
                    >
                      <CategoryIcon name={goal.icon} className="h-5 w-5" />
                    </span>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <h2
                        className="truncate text-[15px] font-semibold leading-snug text-slate-900 dark:text-slate-100"
                        title={goal.name}
                      >
                        {goal.name}
                      </h2>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {goal.linked_account_name && (
                          <Badge
                            variant="secondary"
                            className="gap-1 px-2 py-0.5 text-[10px] font-medium"
                          >
                            <Landmark className="h-2.5 w-2.5 shrink-0" />
                            <span className="max-w-[140px] truncate">
                              {goal.linked_account_name}
                            </span>
                          </Badge>
                        )}
                        {goal.status === 'completed' && (
                          <Badge
                            variant="success"
                            className="gap-1 px-2 py-0.5 text-[10px]"
                          >
                            <CheckCircle2 className="h-2.5 w-2.5" />
                            Realizado
                          </Badge>
                        )}
                        {goal.status === 'archived' && (
                          <Badge
                            variant="secondary"
                            className="px-2 py-0.5 text-[10px]"
                          >
                            Arquivado
                          </Badge>
                        )}
                        {isOverdue && (
                          <Badge
                            variant="destructive"
                            className="px-2 py-0.5 text-[10px]"
                          >
                            Prazo vencido
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Bloco central em SubCard inspirado no layout de Objetivos */}
                  <SubCard className="space-y-2 p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--text-secondary)]">
                        Objetivo
                      </span>
                      <MoneyValue cents={goal.target_cents} size="sm" />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
                        <Calendar className="h-3 w-3 shrink-0" />
                        Espero alcançar em
                      </span>

                      {goal.target_date ? (
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <span className="font-medium tabular-nums text-slate-800 dark:text-slate-200">
                            {formatGoalDateBR(goal.target_date)}
                          </span>
                          {daysInfo && goal.status !== 'completed' && (
                            <span
                              className={cn(
                                'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                                daysInfo.tone === 'overdue'
                                  ? 'bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-300'
                                  : daysInfo.tone === 'today'
                                    ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300'
                                    : 'bg-slate-200/80 text-slate-600 dark:bg-slate-700/80 dark:text-slate-300',
                              )}
                            >
                              {daysInfo.label}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">
                          Sem prazo definido
                        </span>
                      )}
                    </div>

                    {goal.ideal_monthly_cents !== null &&
                      goal.ideal_monthly_cents > 0 &&
                      goal.status === 'active' && (
                        <div className="flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2">
                          <span className="font-medium text-amber-800 dark:text-amber-300">
                            Ideal por mês
                          </span>
                          <MoneyValue
                            cents={goal.ideal_monthly_cents}
                            size="sm"
                            tone="inherit"
                            className="text-amber-700 dark:text-amber-300"
                          />
                        </div>
                      )}
                  </SubCard>

                  {/* Bloco de progresso: Ring + Acumulado + Faltam */}
                  <div className="flex items-center gap-4 pt-0.5">
                    <CircularProgressRing
                      percent={goal.progress_percent}
                      size={76}
                      strokeWidth={6}
                      color={goalColor}
                      hidePercent={hidePercent}
                    />

                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-secondary)]">
                        Acumulado
                      </p>
                      <MoneyValue cents={goal.current_cents} size="lg" />
                      {goal.remaining_cents === 0 ? (
                        <p className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          Meta atingida!
                        </p>
                      ) : (
                        <p className="flex flex-wrap items-baseline gap-1 text-xs text-[var(--text-secondary)]">
                          <span>faltam</span>
                          <MoneyValue
                            cents={goal.remaining_cents}
                            size="sm"
                            tone="muted"
                          />
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Rodapé de ações */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--surface-subcard)]/35 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleOpenHistory(goal)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                      title="Ver histórico de aportes e resgates"
                    >
                      <History className="h-3.5 w-3.5" />
                      <span>Histórico ({goal.contributions_count})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenEdit(goal)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                      title="Editar objetivo"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Editar</span>
                    </button>

                    {goal.status === 'archived' ? (
                      <button
                        type="button"
                        disabled={isBusyStatus}
                        onClick={() => void handleStatusChange(goal, 'active')}
                        className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                        title="Reabrir objetivo"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Reabrir</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusyStatus}
                        onClick={() =>
                          void handleStatusChange(goal, 'archived')
                        }
                        className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                        title="Arquivar objetivo"
                      >
                        <Archive className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Arquivar</span>
                      </button>
                    )}

                    {goal.status === 'completed' && (
                      <button
                        type="button"
                        disabled={isBusyStatus}
                        onClick={() => void handleStatusChange(goal, 'active')}
                        className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                        title="Reabrir para em andamento"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Reabrir</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setDeletingGoal(goal)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400 cursor-pointer"
                      title="Excluir objetivo"
                      aria-label={`Excluir objetivo ${goal.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {goal.status !== 'archived' && (
                    <button
                      type="button"
                      onClick={() => handleOpenContribution(goal, 'deposit')}
                      className={cn(
                        'inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 cursor-pointer',
                        goalsTheme.cta,
                      )}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Depositar
                    </button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Drawer Histórico de Aportes (antes dos modais para que o modal de aporte sobreponha o drawer) */}
      <GoalHistoryDrawer
        goalId={historyGoalId}
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        disableEscape={contributionOpen}
        onNewContribution={(goal, kind = 'deposit') => {
          handleOpenContribution(goal, kind);
        }}
      />

      {/* Modal Criar / Editar Objetivo */}
      <GoalFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        goal={editingGoal}
      />

      {/* Modal Depositar / Resgatar */}
      <GoalContributionDialog
        open={contributionOpen}
        onOpenChange={setContributionOpen}
        goal={contributionGoal}
        initialKind={contributionKind}
      />

      {/* Confirmação de Exclusão */}
      <Dialog
        open={deletingGoal !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setDeletingGoal(null);
        }}
        title="Excluir objetivo"
        description="Esta ação remove o objetivo e seu histórico de aportes."
        className="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            Tem certeza que deseja excluir{' '}
            <strong className="font-semibold text-slate-900 dark:text-slate-100">
              {deletingGoal?.name}
            </strong>
            ? Lançamentos e transferências já criados nas contas bancárias
            permanecerão intactos.
          </p>
          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeletingGoal(null)}
              disabled={deleteGoalMutation.isPending}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleConfirmDelete()}
              disabled={deleteGoalMutation.isPending}
            >
              {deleteGoalMutation.isPending ? 'Excluindo...' : 'Excluir objetivo'}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
