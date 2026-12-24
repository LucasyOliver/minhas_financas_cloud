import { ChevronRight, MoreHorizontal } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatCentsToBRL, formatPercentBR } from '@/lib/currency';
import { useAppState } from '@/stores/appStore';
import type { RecurrenceBreakdownOut } from '@/types/reports';
import type { RecurrenceType } from '@/types/transactions';

interface RecurrenceDonutCardProps {
  data: RecurrenceBreakdownOut;
}

interface RecurrenceSlice {
  key: RecurrenceType;
  label: string;
  amountCents: number;
  sharePercent: number;
  color: string;
}

interface SliceTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: RecurrenceSlice }>;
}

function RecurrenceTooltip({ active, payload }: SliceTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0].payload;

  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
      <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
        <span
          className="h-2.5 w-2.5 rounded-full shrink-0"
          style={{ backgroundColor: item.color }}
        />
        <span>{item.label}</span>
      </div>
      <div className="mt-1 flex items-center justify-between gap-4 text-slate-600 dark:text-slate-300">
        <span className="font-semibold tabular-nums">
          {formatCentsToBRL(item.amountCents)}
        </span>
        <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium tabular-nums dark:bg-slate-800">
          {formatPercentBR(item.sharePercent)}
        </span>
      </div>
    </div>
  );
}

interface PieLabelArgs {
  cx: number;
  cy: number;
  midAngle: number;
  innerRadius: number;
  outerRadius: number;
  percent?: number;
  sharePercent?: number;
  payload?: RecurrenceSlice;
}

const RADIAN = Math.PI / 180;

function renderInnerPercentLabel({
  cx,
  cy,
  midAngle,
  innerRadius,
  outerRadius,
  percent = 0,
  sharePercent,
  payload,
}: PieLabelArgs) {
  const resolvedPercent =
    typeof sharePercent === 'number'
      ? sharePercent
      : typeof payload?.sharePercent === 'number'
        ? payload.sharePercent
        : percent <= 1
          ? percent * 100
          : percent;

  if (resolvedPercent < 7) return null;

  const radius = innerRadius + (outerRadius - innerRadius) * 0.5;
  const x = cx + radius * Math.cos(-midAngle * RADIAN);
  const y = cy + radius * Math.sin(-midAngle * RADIAN);

  return (
    <text
      x={x}
      y={y}
      fill="#FFFFFF"
      textAnchor="middle"
      dominantBaseline="central"
      fontSize={10}
      fontWeight={700}
    >
      {formatPercentBR(resolvedPercent)}
    </text>
  );
}

export function RecurrenceDonutCard({ data }: RecurrenceDonutCardProps) {
  const navigate = useNavigate();
  const { theme } = useAppState();
  const isDark = theme === 'dark';

  const slices: RecurrenceSlice[] = [
    {
      key: 'fixed',
      label: 'Fixas',
      amountCents: data.fixed_cents,
      sharePercent: data.fixed_percent,
      color: '#2563EB',
    },
    {
      key: 'installment',
      label: 'Parceladas',
      amountCents: data.installment_cents,
      sharePercent: data.installment_percent,
      color: '#F59E0B',
    },
    {
      key: 'variable',
      label: 'Variáveis',
      amountCents: data.variable_cents,
      sharePercent: data.variable_percent,
      color: '#DC4C3E',
    },
  ];

  const nonZeroSlices = slices.filter((s) => s.amountCents > 0);
  const hasData = data.total_cents > 0 && nonZeroSlices.length > 0;

  return (
    <Card>
      <CardHeader className="pb-1">
        <CardTitle>Despesas por recorrência</CardTitle>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={() => navigate('/analytics')}
          title="Ver análise de recorrências"
          aria-label="Ver análise de recorrências"
        >
          <MoreHorizontal className="h-4 w-4 text-slate-500 dark:text-slate-400" />
        </Button>
      </CardHeader>

      <CardContent className="space-y-4 pt-1">
        <div className="relative mx-auto h-[196px] w-full max-w-[230px]">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              {hasData ? (
                <>
                  <Pie
                    data={nonZeroSlices}
                    dataKey="amountCents"
                    nameKey="label"
                    cx="50%"
                    cy="50%"
                    innerRadius={56}
                    outerRadius={86}
                    paddingAngle={2}
                    stroke="none"
                    startAngle={90}
                    endAngle={-270}
                    labelLine={false}
                    label={renderInnerPercentLabel}
                    isAnimationActive={false}
                  >
                    {nonZeroSlices.map((slice) => (
                      <Cell
                        key={slice.key}
                        fill={slice.color}
                        className="cursor-pointer outline-none"
                        onClick={() =>
                          navigate(`/transactions?recurrence_type=${slice.key}`)
                        }
                      />
                    ))}
                  </Pie>
                  <Tooltip content={<RecurrenceTooltip />} />
                </>
              ) : (
                <Pie
                  data={[{ name: 'Sem despesas', value: 1 }]}
                  dataKey="value"
                  cx="50%"
                  cy="50%"
                  innerRadius={56}
                  outerRadius={86}
                  stroke="none"
                  isAnimationActive={false}
                >
                  <Cell fill={isDark ? '#1E293B' : '#E2E8F0'} />
                </Pie>
              )}
            </PieChart>
          </ResponsiveContainer>

          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="max-w-[106px] truncate text-sm font-bold text-slate-800 tabular-nums dark:text-slate-100">
              {formatCentsToBRL(data.total_cents)}
            </span>
          </div>
        </div>

        <div className="divide-y divide-slate-200/70 rounded-xl bg-slate-50/90 px-2 py-1 dark:divide-slate-700/60 dark:bg-slate-800/50">
          {slices.map((slice) => (
            <button
              key={slice.key}
              type="button"
              onClick={() =>
                navigate(`/transactions?recurrence_type=${slice.key}`)
              }
              className="group flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-left text-sm transition-colors hover:bg-white/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-slate-800 cursor-pointer"
            >
              <span className="flex items-center gap-2.5 font-medium text-slate-700 dark:text-slate-200">
                <span
                  className="h-2.5 w-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: slice.color }}
                />
                <span>{slice.label}</span>
                <span className="text-xs font-normal text-slate-400 tabular-nums dark:text-slate-500">
                  {formatPercentBR(slice.sharePercent)}
                </span>
              </span>
              <span className="flex items-center gap-1.5 font-semibold text-slate-800 tabular-nums dark:text-slate-100">
                <span>{formatCentsToBRL(slice.amountCents)}</span>
                <ChevronRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-600 dark:text-slate-500 dark:group-hover:text-slate-300" />
              </span>
            </button>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
