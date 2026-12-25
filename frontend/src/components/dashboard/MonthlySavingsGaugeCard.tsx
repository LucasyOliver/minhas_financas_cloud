import { ChevronRight, MoreHorizontal, PiggyBank } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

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
import { formatPercentBR } from '@/lib/currency';
import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';
import type { SavingsSummaryOut } from '@/types/reports';

interface MonthlySavingsGaugeCardProps {
  data: SavingsSummaryOut;
}

const SEGMENT_COLORS = [
  '#EF4444', // vermelho
  '#F97316', // laranja
  '#F59E0B', // âmbar
  '#84CC16', // verde-lima
  '#10B981', // esmeralda
] as const;

const GAUGE_CX = 130;
const GAUGE_CY = 122;
const GAUGE_RADIUS = 92;
const GAUGE_STROKE_WIDTH = 14;
const START_ANGLE_DEG = 174;
const SEGMENT_ARC_DEG = 22.4;
const SEGMENT_GAP_DEG = 14;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy - r * Math.sin(rad),
  };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
): string {
  const start = polarToCartesian(cx, cy, r, startDeg);
  const end = polarToCartesian(cx, cy, r, endDeg);
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 0 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

const GAUGE_SEGMENTS = SEGMENT_COLORS.map((color, idx) => {
  const startDeg = START_ANGLE_DEG - idx * (SEGMENT_ARC_DEG + SEGMENT_GAP_DEG);
  const endDeg = startDeg - SEGMENT_ARC_DEG;
  return {
    index: idx,
    color,
    path: describeArc(GAUGE_CX, GAUGE_CY, GAUGE_RADIUS, startDeg, endDeg),
  };
});

function resolveActiveSegments(
  savingsRatePercent: number,
  incomeCents: number,
  savedCents: number,
): number {
  if (incomeCents <= 0) {
    return savedCents < 0 ? 1 : 0;
  }
  const safeRate = Number.isFinite(savingsRatePercent)
    ? savingsRatePercent
    : 0;
  if (safeRate < 0) return 1;
  if (safeRate === 0) return 0;
  if (safeRate < 5) return 1;
  if (safeRate < 10) return 2;
  if (safeRate < 20) return 3;
  if (safeRate < 35) return 4;
  return 5;
}

export function MonthlySavingsGaugeCard({
  data,
}: MonthlySavingsGaugeCardProps) {
  const navigate = useNavigate();
  const { privacyMode, showPercentagesInPrivacy } = useAppState();
  const hidePercent = privacyMode && !showPercentagesInPrivacy;

  const isEmpty = data.income_cents === 0 && data.expense_cents === 0;
  const safeRate =
    data.income_cents > 0 && Number.isFinite(data.savings_rate_percent)
      ? data.savings_rate_percent
      : 0;

  const activeSegments = hidePercent
    ? 0
    : resolveActiveSegments(safeRate, data.income_cents, data.saved_cents);

  const formattedRate = hidePercent ? '••%' : formatPercentBR(safeRate);

  const rateColorClass = hidePercent
    ? 'text-slate-700 dark:text-slate-200'
    : data.saved_cents < 0
      ? 'text-red-600 dark:text-red-400'
      : safeRate >= 20
        ? 'text-emerald-600 dark:text-emerald-400'
        : safeRate >= 10
          ? 'text-amber-600 dark:text-amber-400'
          : 'text-slate-800 dark:text-slate-100';

  const gaugeAriaLabel = hidePercent
    ? 'Taxa de economia mensal oculta no modo privado'
    : `Taxa de economia mensal de ${formattedRate}, valor economizado ${formatMoneyMasked(data.saved_cents, privacyMode)}`;

  return (
    <Card className="flex h-full flex-col">
      <CardHeader className="pb-2">
        <CardTitle>Economia mensal</CardTitle>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={() => navigate('/analytics')}
          title="Ver análise completa de economia"
          aria-label="Ver análise completa de economia"
        >
          <MoreHorizontal className="h-4 w-4 text-slate-500 dark:text-slate-400" />
        </Button>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col justify-between gap-4 pt-1">
        {isEmpty ? (
          <EmptyState
            compact
            domain="analytics"
            icon={<PiggyBank className="h-5 w-5" />}
            title="Sem movimentações no período"
            description="Registre receitas ou despesas neste mês para acompanhar sua taxa de economia."
          />
        ) : (
          <>
            {/* Gauge Semicircular SVG de 5 segmentos */}
            <div className="relative mx-auto flex w-full max-w-[260px] flex-col items-center pt-1">
              <svg
                viewBox="0 0 260 138"
                className="h-auto w-full overflow-visible"
                role="img"
                aria-label={gaugeAriaLabel}
              >
                {GAUGE_SEGMENTS.map((segment) => {
                  const isActive = segment.index < activeSegments;
                  return (
                    <path
                      key={segment.index}
                      d={segment.path}
                      fill="none"
                      strokeWidth={GAUGE_STROKE_WIDTH}
                      strokeLinecap="round"
                      stroke={isActive ? segment.color : undefined}
                      className={cn(
                        'transition-colors duration-300',
                        !isActive && 'stroke-slate-200 dark:stroke-slate-800',
                      )}
                    />
                  );
                })}
              </svg>

              {/* Valores centralizados sob o arco */}
              <div className="pointer-events-none -mt-[64px] flex flex-col items-center text-center">
                <span
                  className={cn(
                    'text-[28px] leading-none font-bold tracking-tight tabular-nums',
                    rateColorClass,
                  )}
                  title={
                    hidePercent
                      ? 'Porcentagem oculta no modo privado'
                      : `Taxa de economia: ${formattedRate}`
                  }
                >
                  {formattedRate}
                </span>
                <span className="mt-1 text-[11px] font-medium text-[var(--text-secondary)]">
                  Valor economizado
                </span>
                <div
                  className="mt-0.5"
                  title={formatMoneyMasked(data.saved_cents, privacyMode)}
                >
                  <MoneyValue
                    cents={data.saved_cents}
                    size="sm"
                    tone={data.saved_cents >= 0 ? 'income' : 'expense'}
                  />
                </div>
              </div>
            </div>

            {/* Links de receitas e despesas consideradas */}
            <SubCard className="divide-y divide-[var(--border-hairline)] p-1.5">
              <button
                type="button"
                onClick={() => navigate('/transactions?type=income')}
                className="group flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2.5 text-left text-sm transition-colors hover:bg-[var(--surface-card)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer"
              >
                <span className="flex min-w-0 items-center gap-2 text-slate-700 dark:text-slate-200">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                  <span className="truncate font-medium">
                    Receitas consideradas ({data.income_count})
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <MoneyValue
                    cents={data.income_cents}
                    tone="income"
                    size="sm"
                  />
                  <ChevronRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-600 dark:text-slate-500 dark:group-hover:text-slate-300" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => navigate('/transactions?type=expense')}
                className="group flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2.5 text-left text-sm transition-colors hover:bg-[var(--surface-card)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer"
              >
                <span className="flex min-w-0 items-center gap-2 text-slate-700 dark:text-slate-200">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-red-500" />
                  <span className="truncate font-medium">
                    Despesas consideradas ({data.expense_count})
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <MoneyValue
                    cents={data.expense_cents}
                    tone="expense"
                    size="sm"
                  />
                  <ChevronRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-600 dark:text-slate-500 dark:group-hover:text-slate-300" />
                </span>
              </button>
            </SubCard>
          </>
        )}
      </CardContent>
    </Card>
  );
}
