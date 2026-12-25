import type { LucideIcon } from 'lucide-react';
import {
  ArrowDownRight,
  ArrowUpRight,
  CreditCard,
  Landmark,
  Minus,
  MoreHorizontal,
  PiggyBank,
  Plus,
  Scale,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import {
  formatMoneyMasked,
  type MoneyTone,
  MoneyValue,
} from '@/components/shared/MoneyValue';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { formatPercentBR } from '@/lib/currency';
import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';
import type {
  DashboardKpisOut,
  KpiMetricOut,
  SavingsSummaryOut,
} from '@/types/reports';

interface OverviewKpisRowProps {
  kpis: DashboardKpisOut;
  savingsSummary?: SavingsSummaryOut;
  mode?: '6' | '4';
}

interface MoneyKpiCardItem {
  kind: 'money';
  id: string;
  label: string;
  amountCents: number;
  vsPreviousPercent: number | null;
  hasComparison: boolean;
  fallbackSubtitle?: string;
  Icon: LucideIcon;
  to: string;
  iconBgClass: string;
  moneyTone: MoneyTone;
  pillClass: string;
}

interface SavingsRateKpiCardItem {
  kind: 'savings_rate';
  id: string;
  label: string;
  ratePercent: number;
  savedCents: number;
  hasIncome: boolean;
  Icon: LucideIcon;
  to: string;
  iconBgClass: string;
  pillClass: string;
}

type KpiCardItem = MoneyKpiCardItem | SavingsRateKpiCardItem;

function formatComparisonPercent(percent: number): string {
  return `${Math.abs(percent).toLocaleString('pt-BR', {
    maximumFractionDigits: 1,
  })}%`;
}

function buildMoneyMetricItem(
  id: string,
  label: string,
  metric: KpiMetricOut,
  Icon: LucideIcon,
  to: string,
  iconBgClass: string,
  moneyTone: MoneyTone,
  pillClass: string,
): MoneyKpiCardItem {
  return {
    kind: 'money',
    id,
    label,
    amountCents: metric.amount_cents,
    vsPreviousPercent: metric.vs_previous_month_percent,
    hasComparison: true,
    Icon,
    to,
    iconBgClass,
    moneyTone,
    pillClass,
  };
}

export function OverviewKpisRow({
  kpis,
  savingsSummary,
  mode = '6',
}: OverviewKpisRowProps) {
  const navigate = useNavigate();
  const { privacyMode, showPercentagesInPrivacy } = useAppState();
  const hidePercent = privacyMode && !showPercentagesInPrivacy;

  const accountsBalanceItem = buildMoneyMetricItem(
    'accounts_balance',
    'Saldo nas contas',
    kpis.accounts_balance,
    Landmark,
    '/accounts',
    'bg-blue-600 dark:bg-blue-500',
    'balance',
    'bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300',
  );

  const totalReceivedItem = buildMoneyMetricItem(
    'total_received',
    'Total recebido',
    kpis.total_received,
    Plus,
    '/transactions?type=income',
    'bg-emerald-600 dark:bg-emerald-500',
    'income',
    'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300',
  );

  const totalSpentItem = buildMoneyMetricItem(
    'total_spent',
    'Total gasto',
    kpis.total_spent,
    Minus,
    '/transactions?type=expense',
    'bg-red-600 dark:bg-red-500',
    'expense',
    'bg-red-50 text-red-700 dark:bg-red-950/70 dark:text-red-300',
  );

  const totalInvoicesItem = buildMoneyMetricItem(
    'total_invoices',
    'Total faturas',
    kpis.total_invoices,
    CreditCard,
    '/cards',
    'bg-violet-600 dark:bg-violet-500',
    'balance',
    'bg-violet-50 text-violet-700 dark:bg-violet-950/70 dark:text-violet-300',
  );

  const savedCents =
    savingsSummary?.saved_cents ??
    kpis.total_received.amount_cents - kpis.total_spent.amount_cents;

  const monthlyBalanceItem: MoneyKpiCardItem = {
    kind: 'money',
    id: 'monthly_balance',
    label: 'Balanço do mês',
    amountCents: savedCents,
    vsPreviousPercent: null,
    hasComparison: false,
    fallbackSubtitle: savingsSummary
      ? `${savingsSummary.income_count + savingsSummary.expense_count} lançamentos`
      : 'Receitas − Despesas',
    Icon: Scale,
    to: '/analytics',
    iconBgClass: 'bg-indigo-600 dark:bg-indigo-500',
    moneyTone: 'auto',
    pillClass:
      'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300',
  };

  const savingsRatePercent =
    savingsSummary &&
    savingsSummary.income_cents > 0 &&
    Number.isFinite(savingsSummary.savings_rate_percent)
      ? savingsSummary.savings_rate_percent
      : 0;

  const monthlySavingsItem: SavingsRateKpiCardItem = {
    kind: 'savings_rate',
    id: 'monthly_savings_kpi',
    label: 'Economia mensal',
    ratePercent: savingsRatePercent,
    savedCents,
    hasIncome: (savingsSummary?.income_cents ?? 0) > 0,
    Icon: PiggyBank,
    to: '/analytics',
    iconBgClass: 'bg-teal-600 dark:bg-teal-500',
    pillClass:
      'bg-teal-50 text-teal-700 dark:bg-teal-950/70 dark:text-teal-300',
  };

  const items: KpiCardItem[] =
    mode === '4'
      ? [
          accountsBalanceItem,
          totalReceivedItem,
          totalSpentItem,
          totalInvoicesItem,
        ]
      : [
          accountsBalanceItem,
          monthlyBalanceItem,
          totalReceivedItem,
          totalSpentItem,
          totalInvoicesItem,
          monthlySavingsItem,
        ];

  const isSixMode = mode === '6';

  return (
    <section aria-label="Visão geral" className="space-y-3">
      <div className="flex items-center justify-between px-0.5">
        <h2 className="text-[15px] font-semibold text-slate-800 dark:text-slate-100">
          Visão geral
        </h2>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={() => navigate('/analytics')}
          title="Explorar gráficos e relatórios"
          aria-label="Explorar gráficos e relatórios"
        >
          <MoreHorizontal className="h-4 w-4 text-slate-500 dark:text-slate-400" />
        </Button>
      </div>

      <div
        className={cn(
          'grid grid-cols-1 gap-3.5 sm:grid-cols-2',
          isSixMode ? 'lg:grid-cols-3 xl:grid-cols-6' : 'lg:grid-cols-4 gap-4',
        )}
      >
        {items.map((item) => {
          const { Icon } = item;

          return (
            <Card
              key={item.id}
              onClick={() => navigate(item.to)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  navigate(item.to);
                }
              }}
              role="button"
              tabIndex={0}
              className={cn(
                'group flex flex-col justify-between gap-2.5 transition-colors hover:border-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:border-slate-700 cursor-pointer',
                isSixMode ? 'p-3.5' : 'p-4 gap-3',
              )}
            >
              {isSixMode ? (
                /* Layout compacto para 6 colunas: ícone circular sólido + rótulo no topo e valor largo abaixo */
                <div className="space-y-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={cn(
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white shadow-xs transition-transform group-hover:scale-105',
                        item.iconBgClass,
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <p className="min-w-0 truncate text-xs font-medium text-[var(--text-secondary)]">
                      {item.label}
                    </p>
                  </div>

                  {item.kind === 'money' ? (
                    <div
                      className="truncate leading-tight"
                      title={formatMoneyMasked(item.amountCents, privacyMode)}
                    >
                      <MoneyValue
                        cents={item.amountCents}
                        size="md"
                        tone={item.moneyTone}
                        className="max-w-full truncate leading-tight"
                      />
                    </div>
                  ) : (
                    <div
                      className="truncate leading-tight"
                      title={
                        hidePercent
                          ? 'Porcentagem oculta no modo privado'
                          : `Economia mensal: ${formatPercentBR(item.ratePercent)}`
                      }
                    >
                      <span
                        className={cn(
                          'text-base font-semibold tabular-nums tracking-tight',
                          hidePercent
                            ? 'text-slate-600 dark:text-slate-300'
                            : item.savedCents < 0
                              ? 'text-red-600 dark:text-red-400'
                              : item.ratePercent >= 20
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-900 dark:text-slate-100',
                        )}
                      >
                        {hidePercent ? '••%' : formatPercentBR(item.ratePercent)}
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                /* Layout clássico de 4 colunas */
                <div className="flex items-center gap-3">
                  <span
                    className={cn(
                      'flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white shadow-xs transition-transform group-hover:scale-105',
                      item.iconBgClass,
                    )}
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    {item.kind === 'money' && (
                      <div
                        className="truncate leading-tight"
                        title={formatMoneyMasked(item.amountCents, privacyMode)}
                      >
                        <MoneyValue
                          cents={item.amountCents}
                          size="md"
                          tone={item.moneyTone}
                          className="max-w-full truncate leading-tight"
                        />
                      </div>
                    )}
                    <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">
                      {item.label}
                    </p>
                  </div>
                </div>
              )}

              {/* Rodapé / pílula contextual */}
              <div className="min-w-0">
                {item.kind === 'savings_rate' ? (
                  <span
                    className={cn(
                      'inline-flex max-w-full items-center gap-1 truncate rounded-full px-2 py-0.5 text-[11px] font-medium',
                      item.pillClass,
                    )}
                    title={formatMoneyMasked(item.savedCents, privacyMode)}
                  >
                    <MoneyValue
                      cents={item.savedCents}
                      size="xs"
                      tone={item.savedCents >= 0 ? 'income' : 'expense'}
                      className="text-[11px]"
                    />
                  </span>
                ) : !item.hasComparison ? (
                  <span
                    className={cn(
                      'inline-flex max-w-full items-center truncate rounded-full px-2 py-0.5 text-[11px] font-medium',
                      item.pillClass,
                    )}
                  >
                    {item.fallbackSubtitle}
                  </span>
                ) : item.vsPreviousPercent !== null ? (
                  <span
                    className={cn(
                      'inline-flex max-w-full items-center gap-1 truncate rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums',
                      item.pillClass,
                    )}
                  >
                    {hidePercent ? (
                      <Minus className="h-3 w-3 shrink-0" />
                    ) : item.vsPreviousPercent > 0 ? (
                      <ArrowUpRight className="h-3 w-3 shrink-0" />
                    ) : item.vsPreviousPercent < 0 ? (
                      <ArrowDownRight className="h-3 w-3 shrink-0" />
                    ) : (
                      <Minus className="h-3 w-3 shrink-0" />
                    )}
                    <span className="truncate">
                      {hidePercent
                        ? '••%'
                        : formatComparisonPercent(item.vsPreviousPercent)}{' '}
                      vs. mês ant.
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    Sem base anterior
                  </span>
                )}
              </div>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
