import type { LucideIcon } from 'lucide-react';
import {
  ArrowDownRight,
  ArrowUpRight,
  CreditCard,
  Landmark,
  Minus,
  MoreHorizontal,
  Plus,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import {
  formatMoneyMasked,
  type MoneyTone,
  MoneyValue,
} from '@/components/shared/MoneyValue';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';
import type { DashboardKpisOut, KpiMetricOut } from '@/types/reports';

interface OverviewKpisRowProps {
  kpis: DashboardKpisOut;
}

interface KpiCardConfig {
  id: string;
  label: string;
  metric: KpiMetricOut;
  Icon: LucideIcon;
  to: string;
  iconBgClass: string;
  moneyTone: MoneyTone;
  pillClass: string;
}

function formatComparisonPercent(percent: number): string {
  return `${Math.abs(percent).toLocaleString('pt-BR', {
    maximumFractionDigits: 1,
  })}%`;
}

export function OverviewKpisRow({ kpis }: OverviewKpisRowProps) {
  const navigate = useNavigate();
  const { privacyMode, showPercentagesInPrivacy } = useAppState();
  const hidePercent = privacyMode && !showPercentagesInPrivacy;

  const items: KpiCardConfig[] = [
    {
      id: 'accounts_balance',
      label: 'Saldo nas contas',
      metric: kpis.accounts_balance,
      Icon: Landmark,
      to: '/accounts',
      iconBgClass: 'bg-blue-600 dark:bg-blue-500',
      moneyTone: 'balance',
      pillClass:
        'bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300',
    },
    {
      id: 'total_received',
      label: 'Total recebido',
      metric: kpis.total_received,
      Icon: Plus,
      to: '/transactions?type=income',
      iconBgClass: 'bg-emerald-600 dark:bg-emerald-500',
      moneyTone: 'income',
      pillClass:
        'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300',
    },
    {
      id: 'total_spent',
      label: 'Total gasto',
      metric: kpis.total_spent,
      Icon: Minus,
      to: '/transactions?type=expense',
      iconBgClass: 'bg-red-600 dark:bg-red-500',
      moneyTone: 'expense',
      pillClass: 'bg-red-50 text-red-700 dark:bg-red-950/70 dark:text-red-300',
    },
    {
      id: 'total_invoices',
      label: 'Total faturas',
      metric: kpis.total_invoices,
      Icon: CreditCard,
      to: '/cards',
      iconBgClass: 'bg-blue-600 dark:bg-blue-500',
      moneyTone: 'balance',
      pillClass:
        'bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300',
    },
  ];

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

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((item) => {
          const { Icon, metric } = item;
          const pct = metric.vs_previous_month_percent;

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
              className="group flex flex-col justify-between gap-3 p-4 transition-colors hover:border-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:border-slate-700 cursor-pointer"
            >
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
                  <div
                    className="truncate leading-tight"
                    title={formatMoneyMasked(metric.amount_cents, privacyMode)}
                  >
                    <MoneyValue
                      cents={metric.amount_cents}
                      size="md"
                      tone={item.moneyTone}
                      className="max-w-full truncate leading-tight"
                    />
                  </div>
                  <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">
                    {item.label}
                  </p>
                </div>
              </div>

              <div>
                {pct !== null ? (
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium tabular-nums',
                      item.pillClass,
                    )}
                  >
                    {hidePercent ? (
                      <Minus className="h-3 w-3 shrink-0" />
                    ) : pct > 0 ? (
                      <ArrowUpRight className="h-3 w-3 shrink-0" />
                    ) : pct < 0 ? (
                      <ArrowDownRight className="h-3 w-3 shrink-0" />
                    ) : (
                      <Minus className="h-3 w-3 shrink-0" />
                    )}
                    <span>
                      {hidePercent ? '••%' : formatComparisonPercent(pct)} vs. mês anterior
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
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
