import * as React from 'react';
import { LayoutGrid } from 'lucide-react';

import { EmptyState } from '@/components/shared/EmptyState';
import { formatMoneyMasked, MoneyValue } from '@/components/shared/MoneyValue';
import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';
import type { RecurrenceBreakdownOut } from '@/types/reports';
import type { RecurrenceType } from '@/types/transactions';

import { formatPercentBR } from './formatPercent';

interface RecurrenceWaffleGroup {
  key: RecurrenceType;
  name: string;
  description: string;
  cents: number;
  percent: number;
  color: string;
  badgeBgClass: string;
  badgeTextClass: string;
  cells: number;
}

interface WaffleCell {
  index: number;
  row: number;
  col: number;
  group: RecurrenceWaffleGroup;
}

interface RecurrenceWaffleChartProps {
  breakdown: RecurrenceBreakdownOut;
  onSelectRecurrence?: (recurrence: RecurrenceType) => void;
}

const TOTAL_WAFFLE_CELLS = 100;

const RECURRENCE_META: {
  key: RecurrenceType;
  name: string;
  description: string;
  color: string;
  badgeBgClass: string;
  badgeTextClass: string;
}[] = [
  {
    key: 'fixed',
    name: 'Fixas',
    description: 'Despesas recorrentes mensais',
    color: '#6366F1',
    badgeBgClass: 'bg-indigo-500/12 dark:bg-indigo-500/20',
    badgeTextClass: 'text-indigo-700 dark:text-indigo-300',
  },
  {
    key: 'installment',
    name: 'Parceladas',
    description: 'Compras divididas em parcelas',
    color: '#F59E0B',
    badgeBgClass: 'bg-amber-500/12 dark:bg-amber-500/20',
    badgeTextClass: 'text-amber-700 dark:text-amber-300',
  },
  {
    key: 'variable',
    name: 'Variáveis',
    description: 'Gastos pontuais do período',
    color: '#14B8A6',
    badgeBgClass: 'bg-teal-500/12 dark:bg-teal-500/20',
    badgeTextClass: 'text-teal-700 dark:text-teal-300',
  },
];

/**
 * Aloca exatamente 100 células usando o método de maiores restos (Largest Remainder Method),
 * garantindo que grupos com valor > 0 recebam ao menos 1 célula sem distorcer o total de 100.
 */
function allocateWaffleCells(
  items: { key: RecurrenceType; cents: number }[],
): Record<RecurrenceType, number> {
  const result: Record<RecurrenceType, number> = {
    fixed: 0,
    installment: 0,
    variable: 0,
  };

  const totalCents = items.reduce((sum, item) => sum + Math.max(0, item.cents), 0);
  if (totalCents <= 0) {
    return result;
  }

  const active = items
    .filter((item) => item.cents > 0)
    .map((item, order) => {
      const exact = (item.cents / totalCents) * TOTAL_WAFFLE_CELLS;
      const floored = Math.floor(exact);
      return {
        key: item.key,
        cents: item.cents,
        order,
        cells: floored,
        remainder: exact - floored,
      };
    });

  let remaining =
    TOTAL_WAFFLE_CELLS - active.reduce((sum, entry) => sum + entry.cells, 0);

  const byRemainder = [...active].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder;
    if (b.cents !== a.cents) return b.cents - a.cents;
    return a.order - b.order;
  });

  for (let i = 0; i < remaining && i < byRemainder.length; i += 1) {
    byRemainder[i].cells += 1;
  }

  // Garante visibilidade (>= 1 célula) para categorias com valor > 0 e < 0,5%
  for (const entry of active) {
    if (entry.cells === 0) {
      const donor = [...active]
        .filter((candidate) => candidate.key !== entry.key && candidate.cells >= 2)
        .sort((a, b) => b.cells - a.cells || b.cents - a.cents)[0];

      if (donor) {
        donor.cells -= 1;
        entry.cells = 1;
      }
    }
  }

  for (const entry of active) {
    result[entry.key] = entry.cells;
  }

  return result;
}

export function RecurrenceWaffleChart({
  breakdown,
  onSelectRecurrence,
}: RecurrenceWaffleChartProps) {
  const { privacyMode, showPercentagesInPrivacy } = useAppState();
  const hidePercent = privacyMode && !showPercentagesInPrivacy;
  const [hoveredKey, setHoveredKey] = React.useState<RecurrenceType | null>(null);
  const [hoveredCell, setHoveredCell] = React.useState<WaffleCell | null>(null);

  const groups = React.useMemo<RecurrenceWaffleGroup[]>(() => {
    const rawValues: Record<RecurrenceType, { cents: number; percent: number }> = {
      fixed: {
        cents: breakdown.fixed_cents,
        percent: breakdown.fixed_percent,
      },
      installment: {
        cents: breakdown.installment_cents,
        percent: breakdown.installment_percent,
      },
      variable: {
        cents: breakdown.variable_cents,
        percent: breakdown.variable_percent,
      },
    };

    const allocations = allocateWaffleCells(
      RECURRENCE_META.map((meta) => ({
        key: meta.key,
        cents: rawValues[meta.key].cents,
      })),
    );

    return RECURRENCE_META.map((meta) => ({
      ...meta,
      cents: rawValues[meta.key].cents,
      percent: rawValues[meta.key].percent,
      cells: allocations[meta.key],
    }));
  }, [breakdown]);

  const cells = React.useMemo<WaffleCell[]>(() => {
    const list: WaffleCell[] = [];
    let index = 0;

    for (const group of groups) {
      for (let i = 0; i < group.cells; i += 1) {
        list.push({
          index,
          row: Math.floor(index / 10),
          col: index % 10,
          group,
        });
        index += 1;
      }
    }

    return list;
  }, [groups]);

  const activeGroup = React.useMemo(
    () => (hoveredKey ? groups.find((g) => g.key === hoveredKey) ?? null : null),
    [groups, hoveredKey],
  );

  const hasData = breakdown.total_cents > 0 && cells.length > 0;

  if (!hasData) {
    return (
      <EmptyState
        compact
        domain="expenses"
        icon={<LayoutGrid className="h-5 w-5" />}
        title="Sem despesas registradas"
        description="O mapa 10×10 por recorrência aparecerá assim que houver lançamentos neste período."
      />
    );
  }

  return (
    <div className="flex flex-1 flex-col justify-between gap-4">
      <div className="grid grid-cols-1 items-center gap-5 sm:grid-cols-12">
        {/* Esquerda: Grade 10x10 Waffle Plot */}
        <div className="flex flex-col items-center sm:col-span-5">
          <div
            className="relative w-full max-w-[236px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)] p-3"
            onMouseLeave={() => {
              setHoveredKey(null);
              setHoveredCell(null);
            }}
          >
            <div
              role="img"
              aria-label={`Waffle plot de despesas por recorrência: ${groups
                .map(
                  (g) =>
                    `${g.name} ${hidePercent ? '••%' : formatPercentBR(g.percent)}`,
                )
                .join(', ')}`}
              className="grid aspect-square w-full grid-cols-10 gap-1.5"
            >
              {cells.map((cell) => {
                const isGroupHovered = hoveredKey === cell.group.key;
                const isDimmed = hoveredKey !== null && !isGroupHovered;
                const isExactCell = hoveredCell?.index === cell.index;

                return (
                  <button
                    key={cell.index}
                    type="button"
                    aria-label={`${cell.group.name}: ${formatMoneyMasked(cell.group.cents, privacyMode)} (${hidePercent ? '••%' : formatPercentBR(cell.group.percent)}, ${cell.group.cells} de 100 blocos)`}
                    onMouseEnter={() => {
                      setHoveredKey(cell.group.key);
                      setHoveredCell(cell);
                    }}
                    onFocus={() => {
                      setHoveredKey(cell.group.key);
                      setHoveredCell(cell);
                    }}
                    onBlur={() => {
                      setHoveredKey(null);
                      setHoveredCell(null);
                    }}
                    onClick={() => onSelectRecurrence?.(cell.group.key)}
                    className={cn(
                      'aspect-square w-full rounded-[4px] transition-all duration-150 focus:outline-none cursor-pointer',
                      isDimmed && 'opacity-25 saturate-50',
                      isGroupHovered && 'brightness-105',
                      isExactCell &&
                        'z-10 scale-110 ring-2 ring-slate-900/70 dark:ring-white/90 shadow-sm',
                    )}
                    style={{ backgroundColor: cell.group.color }}
                  />
                );
              })}
            </div>

            {/* Tooltip flutuante contextual ancorado à célula */}
            {hoveredCell && (
              <div
                role="tooltip"
                className={cn(
                  'pointer-events-none absolute z-20 w-48 rounded-xl border border-slate-200/90 bg-white/95 px-3 py-2 text-xs shadow-lg backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95',
                  hoveredCell.row < 4 ? 'bottom-2' : 'top-2',
                  hoveredCell.col < 5 ? 'right-2' : 'left-2',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-[3px]"
                      style={{ backgroundColor: hoveredCell.group.color }}
                    />
                    <span>{hoveredCell.group.name}</span>
                  </div>
                  <span className="font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {hidePercent
                      ? '••%'
                      : formatPercentBR(hoveredCell.group.percent)}
                  </span>
                </div>
                <p className="mt-1 font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                  {formatMoneyMasked(hoveredCell.group.cents, privacyMode)}
                </p>
                <p className="mt-0.5 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  {hoveredCell.group.cells} de 100 blocos (1 bloco = 1%)
                </p>
              </div>
            )}
          </div>

          <div className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-400 dark:text-slate-500">
            <LayoutGrid className="h-3 w-3" />
            <span className="tabular-nums">Grade 10×10 • cada bloco = 1%</span>
          </div>
        </div>

        {/* Direita: Painel resumo contextual + Legenda interativa */}
        <div className="flex min-w-0 flex-col gap-3 sm:col-span-7">
          {/* Painel de destaque dinâmico (Total do período ou grupo em hover) */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)] px-3.5 py-3 transition-colors">
            {activeGroup ? (
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-[3px]"
                      style={{ backgroundColor: activeGroup.color }}
                    />
                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                      {activeGroup.name}
                    </span>
                  </div>
                  <MoneyValue
                    cents={activeGroup.cents}
                    size="lg"
                    tone="default"
                    className="mt-1 text-lg"
                  />
                </div>
                <div className="text-right">
                  <span
                    className={cn(
                      'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums',
                      activeGroup.badgeBgClass,
                      activeGroup.badgeTextClass,
                    )}
                  >
                    {hidePercent ? '••%' : formatPercentBR(activeGroup.percent)}
                  </span>
                  <p className="mt-1 text-[11px] font-medium tabular-nums text-[var(--text-secondary)]">
                    {activeGroup.cells} de 100 blocos
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-xs font-medium uppercase tracking-wide text-[var(--text-secondary)]">
                    Total de despesas
                  </span>
                  <MoneyValue
                    cents={breakdown.total_cents}
                    size="lg"
                    tone="default"
                    className="mt-1 text-lg"
                  />
                </div>
                <div className="text-right">
                  <span className="inline-flex items-center rounded-full bg-slate-200/80 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-slate-700 dark:bg-slate-700/80 dark:text-slate-200">
                    {hidePercent ? '••%' : '100%'}
                  </span>
                  <p className="mt-1 text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                    100 blocos alocados
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Legenda interativa */}
          <div className="divide-y divide-[var(--border-hairline)] rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)] px-1.5 py-1">
            {groups.map((group) => {
              const isHighlighted = hoveredKey === group.key;
              const isDimmed = hoveredKey !== null && !isHighlighted;

              return (
                <button
                  key={group.key}
                  type="button"
                  onMouseEnter={() => {
                    setHoveredKey(group.key);
                    setHoveredCell(null);
                  }}
                  onMouseLeave={() => setHoveredKey(null)}
                  onFocus={() => {
                    setHoveredKey(group.key);
                    setHoveredCell(null);
                  }}
                  onBlur={() => setHoveredKey(null)}
                  onClick={() => onSelectRecurrence?.(group.key)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left transition-all cursor-pointer',
                    isHighlighted
                      ? 'bg-[var(--surface-card)] shadow-xs'
                      : 'hover:bg-[var(--surface-card)]/80',
                    isDimmed && 'opacity-55',
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className="h-3.5 w-3.5 shrink-0 rounded-[4px] shadow-2xs"
                      style={{ backgroundColor: group.color }}
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-800 dark:text-slate-100">
                        {group.name}
                      </p>
                      <p className="text-[11px] tabular-nums text-[var(--text-secondary)]">
                        {group.cells} de 100 blocos
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <MoneyValue
                      cents={group.cents}
                      size="sm"
                      tone="default"
                    />
                    <span
                      className={cn(
                        'inline-flex min-w-[54px] justify-center rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums',
                        group.badgeBgClass,
                        group.badgeTextClass,
                      )}
                    >
                      {hidePercent ? '••%' : formatPercentBR(group.percent)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
