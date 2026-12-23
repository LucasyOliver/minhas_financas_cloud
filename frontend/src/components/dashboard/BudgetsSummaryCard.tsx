import { MoreHorizontal } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatCentsToBRL } from '@/lib/currency';
import { cn } from '@/lib/utils';
import { CategoryIcon } from '@/pages/Categories/CategoryFormDialog';
import type { BudgetEvaluatedOut } from '@/types/budgets';

interface BudgetsSummaryCardProps {
  budgets: BudgetEvaluatedOut[];
  todayMarkerPercent: number | null;
}

const MAX_VISIBLE_BUDGETS = 5;

function getProgressBarColor(budget: BudgetEvaluatedOut): string {
  if (budget.alert_status === 'exceeded') return '#EF4444';
  if (budget.alert_status === 'warning') return '#F59E0B';
  return budget.category_color || '#2563EB';
}

export function BudgetsSummaryCard({
  budgets,
  todayMarkerPercent,
}: BudgetsSummaryCardProps) {
  const navigate = useNavigate();

  const expenseBudgets = budgets.filter((b) => b.budget_type === 'expense');
  const displayedBudgets = (
    expenseBudgets.length > 0 ? expenseBudgets : budgets
  ).slice(0, MAX_VISIBLE_BUDGETS);
  const totalCount =
    expenseBudgets.length > 0 ? expenseBudgets.length : budgets.length;

  const clampedToday =
    todayMarkerPercent !== null
      ? Math.min(100, Math.max(0, todayMarkerPercent))
      : null;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>Orçamentos de despesas</CardTitle>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={() => navigate('/budgets')}
          title="Gerenciar orçamentos"
          aria-label="Gerenciar orçamentos"
        >
          <MoreHorizontal className="h-4 w-4 text-slate-500 dark:text-slate-400" />
        </Button>
      </CardHeader>

      <CardContent className="pt-1">
        {displayedBudgets.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-6 text-center">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Nenhum orçamento de despesa ativo neste mês.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => navigate('/budgets')}
            >
              Configurar orçamentos
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            {/* Container relativo para a linha vertical tracejada "Hoje" alinhada exatamente às barras */}
            <div
              className={cn(
                'relative space-y-4',
                clampedToday !== null && 'pb-7',
              )}
            >
              {clampedToday !== null && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 right-0 bottom-0 left-[48px] z-20"
                >
                  <div
                    className="absolute top-0 bottom-5 border-l border-dashed border-slate-300 dark:border-slate-600"
                    style={{ left: `${clampedToday}%` }}
                  />
                  <span
                    className="absolute bottom-0 -translate-x-1/2 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 shadow-2xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    style={{
                      left: `${Math.min(92, Math.max(8, clampedToday))}%`,
                    }}
                  >
                    Hoje
                  </span>
                </div>
              )}

              {displayedBudgets.map((budget) => {
                const rawPercent = Number.isFinite(budget.utilization_percent)
                  ? budget.utilization_percent
                  : 0;
                const fillWidth = Math.min(100, Math.max(0, rawPercent));
                const barColor = getProgressBarColor(budget);
                const isOver = budget.projected_balance_cents < 0;

                return (
                  <button
                    key={budget.id}
                    type="button"
                    onClick={() => navigate('/budgets')}
                    className="group relative z-10 flex w-full items-center gap-3 rounded-xl text-left transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer"
                  >
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white shadow-xs"
                      style={{
                        backgroundColor: budget.category_color || '#2563EB',
                      }}
                    >
                      <CategoryIcon
                        name={budget.category_icon || 'tag'}
                        className="h-4 w-4"
                      />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="mb-1.5 flex items-baseline justify-between gap-2">
                        <span className="truncate text-sm font-medium text-slate-800 group-hover:text-blue-600 dark:text-slate-100 dark:group-hover:text-blue-400">
                          {budget.name}
                        </span>
                        <span
                          className={cn(
                            'shrink-0 text-xs font-semibold tabular-nums',
                            isOver
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-emerald-600 dark:text-emerald-400',
                          )}
                          title={`Saldo previsto do orçamento: ${formatCentsToBRL(budget.projected_balance_cents)}`}
                        >
                          {formatCentsToBRL(budget.projected_balance_cents)}
                        </span>
                      </div>

                      <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${fillWidth}%`,
                            minWidth:
                              budget.spent_total_cents > 0 ? '8px' : undefined,
                            backgroundColor: barColor,
                          }}
                        />
                      </div>

                      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="truncate tabular-nums">
                          {formatCentsToBRL(budget.spent_total_cents)} de{' '}
                          {formatCentsToBRL(budget.limit_cents)}
                        </span>
                        <span
                          className={cn(
                            'shrink-0 font-medium tabular-nums',
                            budget.alert_status === 'exceeded' &&
                              'text-red-600 dark:text-red-400',
                            budget.alert_status === 'warning' &&
                              'text-amber-600 dark:text-amber-400',
                          )}
                        >
                          {Math.round(rawPercent)}%
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {totalCount > MAX_VISIBLE_BUDGETS && (
              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => navigate('/budgets')}
                  className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                >
                  Ver todos os {totalCount} orçamentos
                </button>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
