import { BellOff, MoreHorizontal, Target } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { BudgetProgressBar } from '@/components/budgets/BudgetProgressBar';
import { EmptyState } from '@/components/shared/EmptyState';
import { formatMoneyMasked, MoneyValue } from '@/components/shared/MoneyValue';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatPercentBR } from '@/lib/currency';
import { cn } from '@/lib/utils';
import { CategoryIcon } from '@/pages/Categories/CategoryFormDialog';
import { useAppState } from '@/stores/appStore';
import type { BudgetEvaluatedOut } from '@/types/budgets';

interface BudgetsSummaryCardProps {
  budgets: BudgetEvaluatedOut[];
  todayMarkerPercent: number | null;
}

const MAX_VISIBLE_BUDGETS = 5;

export function BudgetsSummaryCard({
  budgets,
  todayMarkerPercent,
}: BudgetsSummaryCardProps) {
  const navigate = useNavigate();
  const { privacyMode, showPercentagesInPrivacy } = useAppState();
  const hidePercent = privacyMode && !showPercentagesInPrivacy;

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
          <EmptyState
            compact
            domain="budgets"
            icon={<Target className="h-5 w-5" />}
            title="Nenhum orçamento ativo"
            description="Configure limites mensais por categoria para acompanhar seus gastos."
            actionLabel="Configurar orçamentos"
            onAction={() => navigate('/budgets')}
          />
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
                    className="absolute top-0 bottom-5 border-l border-dashed border-slate-400/80 dark:border-slate-500/90"
                    style={{ left: `${clampedToday}%` }}
                  />
                  <span
                    className="absolute bottom-0 -translate-x-1/2 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-card)] px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300"
                    style={{
                      left: `${Math.min(92, Math.max(8, clampedToday))}%`,
                    }}
                  >
                    Hoje
                  </span>
                </div>
              )}

              {displayedBudgets.map((budget) => {
                const isOver = budget.projected_balance_cents < 0;
                const effectiveColor =
                  budget.effective_color ||
                  budget.category_color ||
                  (budget.budget_type === 'income' ? '#10B981' : '#2563EB');
                const effectiveIcon =
                  budget.effective_icon ||
                  budget.category_icon ||
                  'piggy-bank';
                const pctOfIncomeLabel =
                  budget.is_percentage_of_income &&
                  budget.percentage_of_income_bps !== null
                    ? formatPercentBR(budget.percentage_of_income_bps / 100)
                    : null;

                return (
                  <button
                    key={budget.id}
                    type="button"
                    onClick={() => navigate('/budgets')}
                    className="group relative z-10 flex w-full items-center gap-3 rounded-xl text-left transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer"
                  >
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white shadow-xs ring-1 ring-black/5 dark:ring-white/10"
                      style={{
                        backgroundColor: effectiveColor,
                      }}
                    >
                      <CategoryIcon name={effectiveIcon} className="h-4 w-4" />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="mb-1.5 flex items-baseline justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-sm font-medium text-slate-800 group-hover:text-blue-600 dark:text-slate-100 dark:group-hover:text-blue-400">
                            {budget.name}
                          </span>
                          {!budget.alert_enabled && (
                            <span
                              className="inline-flex shrink-0 text-slate-400 dark:text-slate-500"
                              title="Alerta silenciado"
                            >
                              <BellOff className="h-3 w-3" />
                            </span>
                          )}
                        </span>
                        <span
                          className="shrink-0"
                          title={`Saldo previsto do orçamento: ${formatMoneyMasked(budget.projected_balance_cents, privacyMode)}`}
                        >
                          <MoneyValue
                            cents={budget.projected_balance_cents}
                            size="xs"
                            tone={isOver ? 'expense' : 'income'}
                          />
                        </span>
                      </div>

                      <BudgetProgressBar
                        budget={budget}
                        size="sm"
                        todayMarkerPercent={null}
                        hidePercent={hidePercent}
                      />

                      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
                        <span className="inline-flex items-baseline gap-1 truncate">
                          <MoneyValue
                            cents={budget.spent_total_cents}
                            size="xs"
                            tone="muted"
                            className="text-[11px]"
                          />
                          <span>de</span>
                          <MoneyValue
                            cents={budget.limit_cents}
                            size="xs"
                            tone="muted"
                            className="text-[11px]"
                          />
                        </span>

                        {pctOfIncomeLabel && (
                          <span
                            className="shrink-0 text-[10px] font-medium text-indigo-600 dark:text-indigo-400"
                            title={
                              budget.income_base_cents !== null
                                ? `Meta de ${pctOfIncomeLabel} sobre receitas (base: ${formatMoneyMasked(budget.income_base_cents, privacyMode)})`
                                : `Meta de ${pctOfIncomeLabel} das receitas`
                            }
                          >
                            {pctOfIncomeLabel} receita
                          </span>
                        )}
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
