import { MoreHorizontal, TrendingUp } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { EmptyState } from '@/components/shared/EmptyState';
import { formatMoneyMasked, MoneyValue } from '@/components/shared/MoneyValue';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  SubCard,
} from '@/components/ui/card';
import { useAppState } from '@/stores/appStore';
import type { CashFlowPointOut } from '@/types/reports';

interface CashFlowCardProps {
  data: CashFlowPointOut[];
}

function formatYAxisTick(cents: number): string {
  const value = cents / 100;
  if (value === 0) return '0';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) {
    return `${sign}${(abs / 1_000_000).toLocaleString('pt-BR', {
      maximumFractionDigits: 1,
    })}M`;
  }
  if (abs >= 1_000) {
    return `${sign}${(abs / 1_000).toLocaleString('pt-BR', {
      maximumFractionDigits: 1,
    })}k`;
  }
  return `${sign}${abs.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`;
}

interface CashFlowTooltipProps {
  active?: boolean;
  label?: string;
  payload?: Array<{
    dataKey: string;
    name: string;
    value: number;
    color: string;
  }>;
  privacyMode: boolean;
}

function CashFlowTooltip({
  active,
  label,
  payload,
  privacyMode,
}: CashFlowTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
      <p className="mb-1.5 font-semibold text-slate-900 dark:text-slate-100">
        {label}
      </p>
      <div className="space-y-1">
        {payload.map((entry) => (
          <div
            key={entry.dataKey}
            className="flex items-center justify-between gap-4"
          >
            <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: entry.color }}
              />
              <span>{entry.name}</span>
            </span>
            <span className="font-semibold text-slate-900 tabular-nums dark:text-slate-100">
              {formatMoneyMasked(Number(entry.value ?? 0), privacyMode)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CashFlowCard({ data }: CashFlowCardProps) {
  const navigate = useNavigate();
  const { theme, privacyMode } = useAppState();
  const isDark = theme === 'dark';

  const hasData =
    data.length > 0 &&
    data.some(
      (pt) =>
        pt.income_cents !== 0 ||
        pt.expense_cents !== 0 ||
        pt.balance_cents !== 0,
    );

  const periodIncomeCents = data.reduce((sum, pt) => sum + pt.income_cents, 0);
  const periodExpenseCents = data.reduce(
    (sum, pt) => sum + pt.expense_cents,
    0,
  );
  const periodBalanceCents = periodIncomeCents - periodExpenseCents;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>Fluxo de caixa</CardTitle>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={() => navigate('/analytics')}
          title="Ver fluxo de caixa detalhado"
          aria-label="Ver fluxo de caixa detalhado"
        >
          <MoreHorizontal className="h-4 w-4 text-slate-500 dark:text-slate-400" />
        </Button>
      </CardHeader>

      <CardContent className="space-y-3 pt-1">
        {!hasData ? (
          <EmptyState
            compact
            domain="analytics"
            icon={<TrendingUp className="h-5 w-5" />}
            title="Sem movimentações no fluxo"
            description="Registre receitas ou despesas nos meses recentes para visualizar a evolução."
          />
        ) : (
          <>
            <SubCard className="grid grid-cols-3 gap-2 px-3 py-2.5">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                  <span className="h-2 w-2 shrink-0 rounded-xs bg-emerald-500" />
                  <span className="truncate">Receitas</span>
                </p>
                <MoneyValue
                  cents={periodIncomeCents}
                  size="xs"
                  tone="income"
                  className="mt-0.5 max-w-full truncate"
                />
              </div>
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                  <span className="h-2 w-2 shrink-0 rounded-xs bg-red-500" />
                  <span className="truncate">Despesas</span>
                </p>
                <MoneyValue
                  cents={periodExpenseCents}
                  size="xs"
                  tone="expense"
                  className="mt-0.5 max-w-full truncate"
                />
              </div>
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                  <span className="h-0.5 w-2.5 shrink-0 rounded-full bg-blue-600 dark:bg-blue-400" />
                  <span className="truncate">Saldo</span>
                </p>
                <MoneyValue
                  cents={periodBalanceCents}
                  size="xs"
                  tone="balance"
                  className="mt-0.5 max-w-full truncate"
                />
              </div>
            </SubCard>

            <div className="h-[190px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={data}
                  margin={{
                    top: 6,
                    right: 6,
                    left: privacyMode ? 4 : -16,
                    bottom: 0,
                  }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke={isDark ? '#1E293B' : '#E2E8F0'}
                  />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    tick={{
                      fill: isDark ? '#94A3B8' : '#64748B',
                      fontSize: 11,
                    }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    width={privacyMode ? 58 : 48}
                    tickFormatter={(val: number) =>
                      privacyMode
                        ? formatMoneyMasked(val, true)
                        : formatYAxisTick(val)
                    }
                    tick={{
                      fill: isDark ? '#94A3B8' : '#64748B',
                      fontSize: 11,
                    }}
                  />
                  <Tooltip
                    content={<CashFlowTooltip privacyMode={privacyMode} />}
                    cursor={{
                      fill: isDark
                        ? 'rgba(148, 163, 184, 0.08)'
                        : 'rgba(15, 23, 42, 0.04)',
                    }}
                  />
                  <Bar
                    dataKey="income_cents"
                    name="Receitas"
                    fill="#10B981"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={14}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="expense_cents"
                    name="Despesas"
                    fill="#EF4444"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={14}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="balance_cents"
                    name="Saldo"
                    stroke={isDark ? '#60A5FA' : '#2563EB'}
                    strokeWidth={2}
                    dot={{
                      r: 3,
                      fill: isDark ? '#60A5FA' : '#2563EB',
                      strokeWidth: 0,
                    }}
                    activeDot={{ r: 5 }}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
