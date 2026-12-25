import { cn } from '@/lib/utils';
import type { BudgetEvaluatedOut } from '@/types/budgets';

export type BudgetBarTone = 'emerald' | 'blue' | 'amber' | 'red' | 'rose';

const TONE_STYLES: Record<
  BudgetBarTone,
  {
    track: string;
    fill: string;
    labelOnTrack: string;
    labelOnFill: string;
  }
> = {
  emerald: {
    track:
      'bg-emerald-500/12 ring-1 ring-inset ring-emerald-500/20 dark:bg-emerald-500/15 dark:ring-emerald-400/20',
    fill: 'bg-emerald-500/85 dark:bg-emerald-500/80',
    labelOnTrack: 'text-emerald-900 dark:text-emerald-200',
    labelOnFill: 'text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.28)]',
  },
  blue: {
    track:
      'bg-blue-500/12 ring-1 ring-inset ring-blue-500/20 dark:bg-blue-500/15 dark:ring-blue-400/20',
    fill: 'bg-blue-500/85 dark:bg-blue-500/80',
    labelOnTrack: 'text-blue-900 dark:text-blue-200',
    labelOnFill: 'text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.28)]',
  },
  amber: {
    track:
      'bg-amber-500/15 ring-1 ring-inset ring-amber-500/25 dark:bg-amber-500/18 dark:ring-amber-400/25',
    fill: 'bg-amber-400/90 dark:bg-amber-500/85',
    labelOnTrack: 'text-amber-950 dark:text-amber-200',
    labelOnFill: 'text-amber-950 dark:text-slate-950',
  },
  red: {
    track:
      'bg-red-500/12 ring-1 ring-inset ring-red-500/25 dark:bg-red-500/18 dark:ring-red-400/25',
    fill: 'bg-red-500/85 dark:bg-red-500/80',
    labelOnTrack: 'text-red-900 dark:text-red-200',
    labelOnFill: 'text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.28)]',
  },
  rose: {
    track:
      'bg-rose-500/12 ring-1 ring-inset ring-rose-500/20 dark:bg-rose-500/16 dark:ring-rose-400/20',
    fill: 'bg-rose-400/85 dark:bg-rose-500/75',
    labelOnTrack: 'text-rose-900 dark:text-rose-200',
    labelOnFill: 'text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.28)]',
  },
};

export function resolveBudgetBarTone(budget: BudgetEvaluatedOut): BudgetBarTone {
  if (budget.alert_status === 'exceeded') {
    return budget.alert_enabled ? 'red' : 'rose';
  }
  if (
    budget.alert_enabled &&
    (budget.alert_status === 'warning' || budget.alert_triggered)
  ) {
    return 'amber';
  }
  if (!budget.alert_enabled) {
    return 'blue';
  }
  return 'emerald';
}

export function formatBudgetPercentLabel(value: number): string {
  if (!Number.isFinite(value)) return '0%';
  const rounded = Math.round(value * 10) / 10;
  if (Number.isInteger(rounded)) {
    return `${rounded}%`;
  }
  return `${rounded.toFixed(1).replace('.', ',')}%`;
}

interface BudgetProgressBarProps {
  budget: BudgetEvaluatedOut;
  size?: 'sm' | 'md';
  todayMarkerPercent?: number | null;
  showTodayBadge?: boolean;
  hidePercent?: boolean;
  className?: string;
}

export function BudgetProgressBar({
  budget,
  size = 'md',
  todayMarkerPercent = null,
  showTodayBadge = false,
  hidePercent = false,
  className,
}: BudgetProgressBarProps) {
  const rawPercent = Number.isFinite(budget.utilization_percent)
    ? budget.utilization_percent
    : 0;
  const clampedFillPercent = Math.min(100, Math.max(0, rawPercent));
  const clampedTodayPercent =
    todayMarkerPercent !== null
      ? Math.min(100, Math.max(0, todayMarkerPercent))
      : null;

  const tone = resolveBudgetBarTone(budget);
  const styles = TONE_STYLES[tone];

  const displayPercent = hidePercent
    ? '••%'
    : formatBudgetPercentLabel(rawPercent);

  const isInOverlapZone = clampedFillPercent >= 66 && clampedFillPercent < 88;
  const isCoveredByFill = clampedFillPercent >= 88;

  const alertHint = budget.alert_enabled
    ? `alerta em ${budget.alert_threshold_percent}%`
    : 'alerta silenciado';

  const tooltip = hidePercent
    ? `Utilização oculta no Modo Privado (${alertHint})`
    : `Utilização: ${formatBudgetPercentLabel(rawPercent)} (${alertHint})`;

  return (
    <div
      className={cn(
        'relative w-full select-none',
        size === 'sm' ? 'h-5' : 'h-6',
        className,
      )}
      title={tooltip}
    >
      {/* Trilha pill-shaped e preenchimento */}
      <div
        className={cn(
          'absolute inset-0 overflow-hidden rounded-full',
          styles.track,
        )}
      >
        {clampedFillPercent > 0 && (
          <div
            className={cn(
              'h-full rounded-full transition-all duration-300',
              styles.fill,
            )}
            style={{
              width: `${clampedFillPercent}%`,
              minWidth: budget.spent_total_cents > 0 ? '10px' : undefined,
            }}
          />
        )}
      </div>

      {/* Marcador vertical tracejado "Hoje" */}
      {clampedTodayPercent !== null && (
        <div
          className="pointer-events-none absolute -top-1 -bottom-1 z-10 border-l-[1.5px] border-dashed border-slate-700/80 dark:border-slate-200/80"
          style={{ left: `${clampedTodayPercent}%` }}
          title={`Hoje (${formatBudgetPercentLabel(clampedTodayPercent)} do mês)`}
        >
          {showTodayBadge && (
            <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 rounded bg-slate-700 px-1 py-px text-[9px] leading-none font-medium text-white shadow-xs dark:bg-slate-200 dark:text-slate-900">
              Hoje
            </span>
          )}
        </div>
      )}

      {/* Percentual alinhado à direita dentro da trilha com contraste automático */}
      <div
        className={cn(
          'pointer-events-none relative z-20 flex h-full items-center justify-end',
          size === 'sm' ? 'px-2' : 'px-2.5',
        )}
      >
        <span
          className={cn(
            'font-semibold tabular-nums leading-none',
            size === 'sm' ? 'text-[10px]' : 'text-[11px]',
            isInOverlapZone
              ? 'rounded-full bg-white/85 px-1.5 py-0.5 text-slate-900 shadow-2xs dark:bg-slate-900/85 dark:text-slate-100'
              : isCoveredByFill
                ? styles.labelOnFill
                : styles.labelOnTrack,
          )}
        >
          {displayPercent}
        </span>
      </div>
    </div>
  );
}
