import { formatPercentBR } from '@/lib/currency';
import { cn } from '@/lib/utils';

export interface CircularProgressRingProps {
  percent: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
  hidePercent?: boolean;
  className?: string;
}

export function CircularProgressRing({
  percent,
  size = 76,
  strokeWidth = 6,
  color = '#DF9A26',
  hidePercent = false,
  className,
}: CircularProgressRingProps) {
  const safePercent = Number.isFinite(percent)
    ? Math.min(100, Math.max(0, percent))
    : 0;

  const radius = Math.max(1, (size - strokeWidth) / 2);
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - safePercent / 100);

  const roundedPercent =
    size <= 52
      ? Math.round(safePercent)
      : Math.round(safePercent * 10) / 10;
  const displayLabel = hidePercent ? '••%' : formatPercentBR(roundedPercent);

  const textSizeClass =
    size <= 46
      ? 'text-[10px]'
      : size <= 60
        ? 'text-[11px]'
        : size <= 84
          ? 'text-xs'
          : 'text-sm';

  return (
    <div
      role="progressbar"
      aria-valuenow={hidePercent ? undefined : Math.round(safePercent)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={
        hidePercent ? 'Progresso oculto' : `Progresso de ${displayLabel}`
      }
      style={{ width: size, height: size }}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center select-none',
        className,
      )}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          className="stroke-slate-200 dark:stroke-slate-700/80"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{
            transition: 'stroke-dashoffset 450ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        />
      </svg>

      <span
        className={cn(
          'pointer-events-none absolute inset-0 flex items-center justify-center font-semibold tabular-nums tracking-tight text-slate-800 dark:text-slate-100',
          textSizeClass,
          hidePercent && 'tracking-wider text-slate-500 dark:text-slate-400',
        )}
      >
        {displayLabel}
      </span>
    </div>
  );
}
