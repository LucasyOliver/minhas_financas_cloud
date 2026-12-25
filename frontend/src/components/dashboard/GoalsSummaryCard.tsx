import { ArrowRight, Target } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { CircularProgressRing } from '@/components/shared/CircularProgressRing';
import { EmptyState } from '@/components/shared/EmptyState';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { Card, CardContent, CardHeader, CardTitle, SubCard } from '@/components/ui/card';
import { formatPercentBR } from '@/lib/currency';
import { formatDaysRemainingInfo } from '@/lib/goalUtils';
import { cn } from '@/lib/utils';
import { CategoryIcon } from '@/pages/Categories/CategoryFormDialog';
import { useAppState } from '@/stores/appStore';
import type { GoalsDashboardSummaryOut } from '@/types/reports';

export interface GoalsSummaryCardProps {
  summary?: GoalsDashboardSummaryOut | null;
}

const MAX_VISIBLE_GOALS = 3;

export function GoalsSummaryCard({ summary }: GoalsSummaryCardProps) {
  const navigate = useNavigate();
  const { privacyMode, showPercentagesInPrivacy } = useAppState();
  const hidePercent = privacyMode && !showPercentagesInPrivacy;

  const activeCount = summary?.active_count ?? 0;
  const topGoals = (summary?.top_goals ?? []).slice(0, MAX_VISIBLE_GOALS);
  const overallProgress = Math.min(
    100,
    Math.max(0, summary?.overall_progress_percent ?? 0),
  );

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>Objetivos</CardTitle>
        <button
          type="button"
          onClick={() => navigate('/goals')}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-amber-700 transition-colors hover:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-400/15 cursor-pointer"
        >
          <span>Ver todos</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </CardHeader>

      <CardContent className="pt-1">
        {!summary || activeCount === 0 ? (
          <EmptyState
            compact
            domain="goals"
            icon={<Target className="h-5 w-5" />}
            title="Nenhum objetivo ativo"
            description="Crie metas para reservas, viagens ou conquistas e acompanhe seu progresso."
            actionLabel="Criar objetivo"
            onAction={() => navigate('/goals?new=1')}
          />
        ) : (
          <div className="space-y-3.5">
            {/* Resumo agregado em SubCard */}
            <SubCard className="space-y-2.5 p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                    Total acumulado
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-baseline gap-1.5">
                    <MoneyValue cents={summary.total_current_cents} size="md" />
                    <span className="text-[11px] text-[var(--text-secondary)]">
                      de
                    </span>
                    <MoneyValue
                      cents={summary.total_target_cents}
                      size="xs"
                      tone="muted"
                    />
                  </div>
                </div>

                <span className="shrink-0 rounded-full bg-[#DF9A26]/14 px-2 py-0.5 text-xs font-semibold tabular-nums text-amber-800 dark:bg-amber-400/15 dark:text-amber-300">
                  {hidePercent ? '••%' : formatPercentBR(overallProgress)}
                </span>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700/80">
                <div
                  className="h-full rounded-full bg-[#DF9A26] transition-[width] duration-500 ease-out dark:bg-amber-400"
                  style={{ width: `${overallProgress}%` }}
                />
              </div>
            </SubCard>

            {/* Top 3 objetivos ativos */}
            <div className="space-y-2">
              {topGoals.map((goal) => {
                const daysInfo = formatDaysRemainingInfo(goal.days_remaining);
                const goalColor = goal.color || '#DF9A26';

                return (
                  <button
                    key={goal.id}
                    type="button"
                    onClick={() => navigate('/goals')}
                    className="group flex w-full items-center gap-3 rounded-xl border border-transparent px-2 py-2 text-left transition-colors hover:border-[var(--border-hairline)] hover:bg-[var(--surface-subcard)]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 cursor-pointer"
                  >
                    <CircularProgressRing
                      percent={goal.progress_percent}
                      size={44}
                      strokeWidth={4}
                      color={goalColor}
                      hidePercent={hidePercent}
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white"
                          style={{ backgroundColor: goalColor }}
                        >
                          <CategoryIcon
                            name={goal.icon}
                            className="h-3 w-3"
                          />
                        </span>
                        <span className="truncate text-sm font-medium text-slate-800 group-hover:text-amber-700 dark:text-slate-100 dark:group-hover:text-amber-300">
                          {goal.name}
                        </span>
                      </div>

                      <p
                        className={cn(
                          'mt-0.5 truncate text-[11px]',
                          daysInfo?.tone === 'overdue'
                            ? 'font-medium text-red-600 dark:text-red-400'
                            : daysInfo?.tone === 'today'
                              ? 'font-medium text-blue-600 dark:text-blue-400'
                              : 'text-[var(--text-secondary)]',
                        )}
                      >
                        {daysInfo ? daysInfo.label : 'Sem prazo definido'}
                      </p>
                    </div>

                    <div className="shrink-0 text-right">
                      <MoneyValue cents={goal.current_cents} size="sm" />
                      <p className="flex items-baseline justify-end gap-1 text-[10px] text-[var(--text-secondary)]">
                        <span>de</span>
                        <MoneyValue
                          cents={goal.target_cents}
                          size="xs"
                          tone="muted"
                          className="text-[10px]"
                        />
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {activeCount > MAX_VISIBLE_GOALS && (
              <div className="pt-0.5 text-center">
                <button
                  type="button"
                  onClick={() => navigate('/goals')}
                  className="text-xs font-medium text-amber-700 hover:underline dark:text-amber-300 cursor-pointer"
                >
                  Ver todos os {activeCount} objetivos ativos
                </button>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
