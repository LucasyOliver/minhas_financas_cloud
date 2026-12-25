import * as React from 'react';
import { MoreHorizontal, TrendingUp } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  ResponsiveContainer,
  Scatter,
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
  year?: number;
  month?: number;
}

interface CashFlowChartPoint extends CashFlowPointOut {
  projected_income_marker: number | null;
  projected_expense_marker: number | null;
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

interface DiamondShapeProps {
  cx?: number;
  cy?: number;
  payload?: CashFlowChartPoint;
}

function createDiamondShape(
  markerKey: 'projected_income_marker' | 'projected_expense_marker',
  dx: number,
  strokeColor: string,
  innerFill: string,
) {
  return function ProjectedDiamondShape(
    rawProps: unknown,
  ): React.ReactElement<SVGElement> {
    const props = (rawProps ?? {}) as DiamondShapeProps;
    const { cx, cy, payload } = props;
    const rawValue = payload?.[markerKey];
    if (
      typeof cx !== 'number' ||
      typeof cy !== 'number' ||
      !Number.isFinite(cx) ||
      !Number.isFinite(cy) ||
      typeof rawValue !== 'number' ||
      rawValue <= 0
    ) {
      return <g />;
    }

    const x = cx + dx;
    const y = cy;
    const r = 5.5;
    const points = `${x},${y - r} ${x + r},${y} ${x},${y + r} ${x - r},${y}`;

    return (
      <polygon
        points={points}
        fill={innerFill}
        stroke={strokeColor}
        strokeWidth={2}
      />
    );
  };
}

interface CashFlowTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload?: CashFlowChartPoint;
  }>;
  privacyMode: boolean;
}

function CashFlowTooltip({
  active,
  payload,
  privacyMode,
}: CashFlowTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="min-w-[235px] rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
      <p className="mb-2 font-semibold text-slate-900 dark:text-slate-100">
        {point.label}
      </p>

      <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-3 gap-y-1.5">
        <span />
        <span className="text-right text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
          Consolidado
        </span>
        <span className="text-right text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
          ◇ Previsto
        </span>

        {/* Entradas */}
        <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
          <span className="h-2 w-2 shrink-0 rounded-xs bg-emerald-500" />
          <span>Entradas</span>
        </span>
        <span className="text-right font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
          {formatMoneyMasked(point.effective_income_cents, privacyMode)}
        </span>
        <span className="text-right font-medium tabular-nums text-slate-700 dark:text-slate-200">
          {formatMoneyMasked(point.projected_income_cents, privacyMode)}
        </span>

        {/* Saídas */}
        <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
          <span className="h-2 w-2 shrink-0 rounded-xs bg-red-500" />
          <span>Saídas</span>
        </span>
        <span className="text-right font-semibold tabular-nums text-red-600 dark:text-red-400">
          {formatMoneyMasked(point.effective_expense_cents, privacyMode)}
        </span>
        <span className="text-right font-medium tabular-nums text-slate-700 dark:text-slate-200">
          {formatMoneyMasked(point.projected_expense_cents, privacyMode)}
        </span>

        <div className="col-span-3 my-0.5 border-t border-slate-100 dark:border-slate-800" />

        {/* Balanço */}
        <span className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
          <span className="h-2 w-2 shrink-0 rounded-full bg-blue-500" />
          <span>Balanço</span>
        </span>
        <span
          className={
            privacyMode
              ? 'text-right font-semibold tabular-nums text-slate-600 dark:text-slate-300'
              : point.effective_net_cents < 0
                ? 'text-right font-semibold tabular-nums text-red-600 dark:text-red-400'
                : 'text-right font-semibold tabular-nums text-emerald-600 dark:text-emerald-400'
          }
        >
          {formatMoneyMasked(point.effective_net_cents, privacyMode)}
        </span>
        <span
          className={
            privacyMode
              ? 'text-right font-medium tabular-nums text-slate-600 dark:text-slate-300'
              : point.projected_net_cents < 0
                ? 'text-right font-medium tabular-nums text-red-600 dark:text-red-400'
                : 'text-right font-medium tabular-nums text-emerald-600 dark:text-emerald-400'
          }
        >
          {formatMoneyMasked(point.projected_net_cents, privacyMode)}
        </span>
      </div>
    </div>
  );
}

export function CashFlowCard({ data, year, month }: CashFlowCardProps) {
  const navigate = useNavigate();
  const { theme, privacyMode } = useAppState();
  const isDark = theme === 'dark';

  const hasData =
    data.length > 0 &&
    data.some(
      (pt) =>
        pt.income_cents !== 0 ||
        pt.expense_cents !== 0 ||
        pt.balance_cents !== 0 ||
        pt.effective_income_cents !== 0 ||
        pt.effective_expense_cents !== 0 ||
        pt.projected_income_cents !== 0 ||
        pt.projected_expense_cents !== 0,
    );

  const chartData = React.useMemo<CashFlowChartPoint[]>(
    () =>
      data.map((pt) => ({
        ...pt,
        projected_income_marker:
          pt.projected_income_cents > 0 ? pt.projected_income_cents : null,
        projected_expense_marker:
          pt.projected_expense_cents > 0 ? pt.projected_expense_cents : null,
      })),
    [data],
  );

  const selectedPoint = React.useMemo<CashFlowPointOut | null>(() => {
    if (data.length === 0) return null;
    if (year !== undefined && month !== undefined) {
      const targetMonth = `${year}-${String(month).padStart(2, '0')}`;
      const match = data.find((pt) => pt.month === targetMonth);
      if (match) return match;
    }
    return data[data.length - 1];
  }, [data, month, year]);

  const yDomain = React.useMemo<[number, number] | [number, 'auto']>(() => {
    let maxVal = 0;
    for (const pt of data) {
      maxVal = Math.max(
        maxVal,
        pt.effective_income_cents,
        pt.effective_expense_cents,
        pt.projected_income_cents,
        pt.projected_expense_cents,
      );
    }
    if (maxVal <= 0) return [0, 'auto'];
    return [0, Math.ceil(maxVal * 1.12)];
  }, [data]);

  const incomeDiamondShape = React.useMemo(
    () =>
      createDiamondShape(
        'projected_income_marker',
        -9,
        isDark ? '#34D399' : '#059669',
        isDark ? '#0F172A' : '#FFFFFF',
      ),
    [isDark],
  );

  const expenseDiamondShape = React.useMemo(
    () =>
      createDiamondShape(
        'projected_expense_marker',
        9,
        isDark ? '#F87171' : '#DC2626',
        isDark ? '#0F172A' : '#FFFFFF',
      ),
    [isDark],
  );

  return (
    <Card className="flex h-full flex-col">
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

      <CardContent className="flex flex-1 flex-col justify-between gap-3 pt-1">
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
            {/* Legenda limpa Consolidado vs Previsto */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-[var(--text-secondary)]">
              <div className="flex flex-wrap items-center gap-3.5">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-xs bg-emerald-500" />
                  <span>Entradas</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-xs bg-red-500" />
                  <span>Saídas</span>
                </span>
                <span
                  className="inline-flex items-center gap-1.5"
                  title="Marcador losango indica o valor previsto (efetivado + pendente)"
                >
                  <svg
                    viewBox="0 0 12 12"
                    className="h-3 w-3 shrink-0"
                    aria-hidden="true"
                  >
                    <polygon
                      points="6,1 11,6 6,11 1,6"
                      className="fill-[var(--surface-card)] stroke-slate-600 dark:stroke-slate-300"
                      strokeWidth="1.75"
                    />
                  </svg>
                  <span>◇ Previsto</span>
                </span>
              </div>
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                Últimos {data.length} meses
              </span>
            </div>

            {/* Gráfico ComposedChart: Barras Consolidado + Losangos Previsto */}
            <div className="h-[205px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={chartData}
                  barGap={4}
                  margin={{
                    top: 12,
                    right: 8,
                    left: privacyMode ? 4 : -14,
                    bottom: 0,
                  }}
                >
                  <CartesianGrid
                    strokeDasharray="3 4"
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
                    domain={yDomain}
                    width={privacyMode ? 58 : 48}
                    padding={{ top: 10 }}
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
                    dataKey="effective_income_cents"
                    name="Entradas"
                    fill="#10B981"
                    radius={[4, 4, 0, 0]}
                    barSize={14}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="effective_expense_cents"
                    name="Saídas"
                    fill="#EF4444"
                    radius={[4, 4, 0, 0]}
                    barSize={14}
                    isAnimationActive={false}
                  />
                  <Scatter
                    dataKey="projected_income_marker"
                    name="Entradas previstas"
                    fill="#10B981"
                    shape={incomeDiamondShape}
                    isAnimationActive={false}
                  />
                  <Scatter
                    dataKey="projected_expense_marker"
                    name="Saídas previstas"
                    fill="#EF4444"
                    shape={expenseDiamondShape}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>

            {/* Mini-tabela resumo do mês selecionado */}
            {selectedPoint && (
              <SubCard className="px-3.5 py-2.5">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-hairline)] text-[11px] text-[var(--text-secondary)]">
                      <th className="pb-1.5 text-left font-medium">
                        Resumo ({selectedPoint.label})
                      </th>
                      <th className="px-2 pb-1.5 text-right font-medium">
                        Consolidado
                      </th>
                      <th className="pb-1.5 pl-2 text-right font-medium">
                        ◇ Previsto
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    <tr>
                      <td className="py-1.5 text-slate-700 dark:text-slate-200">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <span className="h-2 w-2 shrink-0 rounded-xs bg-emerald-500" />
                          Entradas
                        </span>
                      </td>
                      <td className="px-2 py-1.5 text-right whitespace-nowrap">
                        <MoneyValue
                          cents={selectedPoint.effective_income_cents}
                          size="xs"
                          tone="income"
                        />
                      </td>
                      <td className="py-1.5 pl-2 text-right whitespace-nowrap">
                        <MoneyValue
                          cents={selectedPoint.projected_income_cents}
                          size="xs"
                          tone="income"
                        />
                      </td>
                    </tr>
                    <tr>
                      <td className="py-1.5 text-slate-700 dark:text-slate-200">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <span className="h-2 w-2 shrink-0 rounded-xs bg-red-500" />
                          Saídas
                        </span>
                      </td>
                      <td className="px-2 py-1.5 text-right whitespace-nowrap">
                        <MoneyValue
                          cents={selectedPoint.effective_expense_cents}
                          size="xs"
                          tone="expense"
                        />
                      </td>
                      <td className="py-1.5 pl-2 text-right whitespace-nowrap">
                        <MoneyValue
                          cents={selectedPoint.projected_expense_cents}
                          size="xs"
                          tone="expense"
                        />
                      </td>
                    </tr>
                    <tr>
                      <td className="pt-1.5 text-slate-800 dark:text-slate-100">
                        <span className="inline-flex items-center gap-1.5 font-semibold">
                          <span className="h-2 w-2 shrink-0 rounded-full bg-blue-500" />
                          Balanço
                        </span>
                      </td>
                      <td className="px-2 pt-1.5 text-right whitespace-nowrap">
                        <MoneyValue
                          cents={selectedPoint.effective_net_cents}
                          size="xs"
                          tone="auto"
                        />
                      </td>
                      <td className="pt-1.5 pl-2 text-right whitespace-nowrap">
                        <MoneyValue
                          cents={selectedPoint.projected_net_cents}
                          size="xs"
                          tone="auto"
                        />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </SubCard>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
