import * as React from 'react';
import { LayoutDashboard } from 'lucide-react';

import { EmptyState } from '@/components/shared/EmptyState';
import { formatMoneyMasked, MoneyValue } from '@/components/shared/MoneyValue';
import { formatCentsToBRL } from '@/lib/currency';
import { cn } from '@/lib/utils';
import { CategoryIcon } from '@/pages/Categories/CategoryFormDialog';
import { useAppState } from '@/stores/appStore';

import { formatCompactBRL, formatPercentBR } from './formatPercent';

export interface CategoryTreemapItem {
  category_id: number;
  name: string;
  icon: string;
  fillColor: string;
  total_cents: number;
  percent: number;
}

interface CategoryExpenseTreemapProps {
  items: CategoryTreemapItem[];
  totalCents: number;
  selectedCategoryId: number | null;
  onSelectCategory: (categoryId: number) => void;
}

interface LayoutTile extends CategoryTreemapItem {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface AreaItem {
  item: CategoryTreemapItem;
  area: number;
}

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

const TILE_GAP = 3;
const TREEMAP_HEIGHT = 248;

function parseHexColor(hex: string): RgbColor {
  const cleaned = hex.trim().replace('#', '');
  if (cleaned.length === 3) {
    const r = Number.parseInt(cleaned[0] + cleaned[0], 16);
    const g = Number.parseInt(cleaned[1] + cleaned[1], 16);
    const b = Number.parseInt(cleaned[2] + cleaned[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return { r, g, b };
    }
  }
  if (cleaned.length >= 6) {
    const r = Number.parseInt(cleaned.slice(0, 2), 16);
    const g = Number.parseInt(cleaned.slice(2, 4), 16);
    const b = Number.parseInt(cleaned.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return { r, g, b };
    }
  }
  return { r: 71, g: 85, b: 105 };
}

function mixRgb(a: RgbColor, b: RgbColor, weightB: number): RgbColor {
  const wA = 1 - weightB;
  return {
    r: Math.round(a.r * wA + b.r * weightB),
    g: Math.round(a.g * wA + b.g * weightB),
    b: Math.round(a.b * wA + b.b * weightB),
  };
}

function rgbToCss({ r, g, b }: RgbColor): string {
  return `rgb(${r}, ${g}, ${b})`;
}

function getRelativeLuminance({ r, g, b }: RgbColor): number {
  const toLinear = (channel: number) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function buildTileVisualTheme(hex: string) {
  const base = parseHexColor(hex);
  const topColor = mixRgb(base, { r: 255, g: 255, b: 255 }, 0.09);
  const bottomColor = mixRgb(base, { r: 15, g: 23, b: 42 }, 0.22);
  const effectiveMid = mixRgb(topColor, bottomColor, 0.5);
  const isLightSurface = getRelativeLuminance(effectiveMid) > 0.48;

  return {
    background: `linear-gradient(155deg, ${rgbToCss(topColor)} 0%, ${rgbToCss(base)} 48%, ${rgbToCss(bottomColor)} 100%)`,
    textColor: isLightSurface ? '#0F172A' : '#FFFFFF',
    mutedTextColor: isLightSurface
      ? 'rgba(15, 23, 42, 0.78)'
      : 'rgba(255, 255, 255, 0.88)',
    chipBg: isLightSurface
      ? 'rgba(15, 23, 42, 0.11)'
      : 'rgba(255, 255, 255, 0.18)',
    textShadow: isLightSurface ? 'none' : '0 1px 2px rgba(15, 23, 42, 0.24)',
    isLightSurface,
  };
}

function worstAspectRatio(row: AreaItem[], sideLength: number): number {
  if (row.length === 0 || sideLength <= 0) return Number.POSITIVE_INFINITY;
  let sum = 0;
  let maxArea = 0;
  let minArea = Number.POSITIVE_INFINITY;

  for (const entry of row) {
    sum += entry.area;
    if (entry.area > maxArea) maxArea = entry.area;
    if (entry.area < minArea) minArea = entry.area;
  }

  if (minArea <= 0 || sum <= 0) return Number.POSITIVE_INFINITY;

  const sideSq = sideLength * sideLength;
  const sumSq = sum * sum;
  return Math.max((sideSq * maxArea) / sumSq, sumSq / (sideSq * minArea));
}

/**
 * Algoritmo Squarified Treemap (Bruls, Huizing, van Wijk) determinístico
 * para otimizar a razão de aspecto de cada bloco no painel estilo índice de ações.
 */
function computeSquarifiedTreemap(
  items: CategoryTreemapItem[],
  width: number,
  height: number,
): LayoutTile[] {
  if (width <= 0 || height <= 0 || items.length === 0) {
    return [];
  }

  const sorted = [...items]
    .filter((item) => item.total_cents > 0)
    .sort((a, b) => b.total_cents - a.total_cents);

  const totalValue = sorted.reduce((sum, item) => sum + item.total_cents, 0);
  if (totalValue <= 0) {
    return [];
  }

  const totalArea = width * height;
  const remaining: AreaItem[] = sorted.map((item) => ({
    item,
    area: (item.total_cents / totalValue) * totalArea,
  }));

  const tiles: LayoutTile[] = [];
  let rect = { x: 0, y: 0, w: width, h: height };
  let cursor = 0;

  while (cursor < remaining.length && rect.w > 0 && rect.h > 0) {
    const shortSide = Math.min(rect.w, rect.h);
    const row: AreaItem[] = [remaining[cursor]];
    cursor += 1;

    while (cursor < remaining.length) {
      const currentWorst = worstAspectRatio(row, shortSide);
      const nextWorst = worstAspectRatio([...row, remaining[cursor]], shortSide);
      if (nextWorst <= currentWorst) {
        row.push(remaining[cursor]);
        cursor += 1;
      } else {
        break;
      }
    }

    const rowArea = row.reduce((sum, entry) => sum + entry.area, 0);

    if (rect.w >= rect.h) {
      const stripWidth = rect.h > 0 ? Math.min(rect.w, rowArea / rect.h) : 0;
      let currentY = rect.y;

      for (const entry of row) {
        const tileHeight = stripWidth > 0 ? entry.area / stripWidth : 0;
        tiles.push({
          ...entry.item,
          x: rect.x,
          y: currentY,
          width: stripWidth,
          height: tileHeight,
        });
        currentY += tileHeight;
      }

      rect = {
        x: rect.x + stripWidth,
        y: rect.y,
        w: Math.max(0, rect.w - stripWidth),
        h: rect.h,
      };
    } else {
      const stripHeight = rect.w > 0 ? Math.min(rect.h, rowArea / rect.w) : 0;
      let currentX = rect.x;

      for (const entry of row) {
        const tileWidth = stripHeight > 0 ? entry.area / stripHeight : 0;
        tiles.push({
          ...entry.item,
          x: currentX,
          y: rect.y,
          width: tileWidth,
          height: stripHeight,
        });
        currentX += tileWidth;
      }

      rect = {
        x: rect.x,
        y: rect.y + stripHeight,
        w: rect.w,
        h: Math.max(0, rect.h - stripHeight),
      };
    }
  }

  return tiles;
}

function withAlpha(hex: string, alphaHex: string): string {
  if (/^#[0-9A-Fa-f]{6}$/.test(hex)) {
    return `${hex}${alphaHex}`;
  }
  return hex;
}

export function CategoryExpenseTreemap({
  items,
  totalCents,
  selectedCategoryId,
  onSelectCategory,
}: CategoryExpenseTreemapProps) {
  const { privacyMode, showPercentagesInPrivacy } = useAppState();
  const hidePercent = privacyMode && !showPercentagesInPrivacy;
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = React.useState<number>(0);
  const [hoveredId, setHoveredId] = React.useState<number | null>(null);
  const [pointerPos, setPointerPos] = React.useState<{ x: number; y: number } | null>(
    null,
  );

  React.useLayoutEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    const updateWidth = () => {
      const measured = element.getBoundingClientRect().width;
      if (measured > 0) {
        setContainerWidth(measured);
      }
    };

    updateWidth();

    if (typeof ResizeObserver === 'undefined') {
      return;
    }

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          setContainerWidth(entry.contentRect.width);
        }
      }
    });

    observer.observe(element);
    return () => observer.disconnect();
  }, [items.length]);

  const sortedItems = React.useMemo(
    () =>
      [...items]
        .filter((item) => item.total_cents > 0)
        .sort((a, b) => b.total_cents - a.total_cents),
    [items],
  );

  const tiles = React.useMemo(
    () => computeSquarifiedTreemap(sortedItems, containerWidth, TREEMAP_HEIGHT),
    [sortedItems, containerWidth],
  );

  const hoveredItem = React.useMemo(
    () =>
      hoveredId !== null
        ? sortedItems.find((item) => item.category_id === hoveredId) ?? null
        : null,
    [hoveredId, sortedItems],
  );

  if (sortedItems.length === 0) {
    return (
      <EmptyState
        compact
        domain="expenses"
        icon={<LayoutDashboard className="h-5 w-5" />}
        title="Sem categorias para exibir"
        description="O mapa de calor de despesas será exibido quando houver lançamentos neste período."
        className="w-full"
      />
    );
  }

  // Posicionamento inteligente do tooltip dentro do canvas sem clipping nas bordas
  const tooltipWidth = 224;
  const tooltipHeight = 96;
  const tooltipLeft = pointerPos
    ? Math.min(
        Math.max(8, pointerPos.x + 14),
        Math.max(8, containerWidth - tooltipWidth - 8),
      )
    : 8;
  const tooltipTop = pointerPos
    ? pointerPos.y + tooltipHeight + 18 > TREEMAP_HEIGHT
      ? Math.max(8, pointerPos.y - tooltipHeight - 10)
      : pointerPos.y + 12
    : 8;

  return (
    <div className="flex w-full flex-col gap-3">
      {/* Barra superior compacta estilo painel de mercado */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-[var(--text-secondary)]">
          <MoneyValue cents={totalCents} size="xs" tone="default" />
          <span className="text-slate-300 dark:text-slate-700">•</span>
          <span className="tabular-nums">
            {sortedItems.length}{' '}
            {sortedItems.length === 1 ? 'categoria' : 'categorias'}
          </span>
        </div>
        <span className="text-[11px] text-slate-400 dark:text-slate-500">
          Clique em um bloco para detalhar evolução
        </span>
      </div>

      {/* Canvas do Treemap estilo índice de ações */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] p-1">
        <div
          ref={containerRef}
          className="relative w-full select-none overflow-hidden rounded-[9px] bg-[var(--surface-card)]"
          style={{ height: `${TREEMAP_HEIGHT}px` }}
          onMouseLeave={() => {
            setHoveredId(null);
            setPointerPos(null);
          }}
        >
          {tiles.map((tile) => {
            const innerW = Math.max(0, tile.width - TILE_GAP);
            const innerH = Math.max(0, tile.height - TILE_GAP);
            if (innerW <= 1 || innerH <= 1) return null;

            const theme = buildTileVisualTheme(tile.fillColor);
            const isSelected = selectedCategoryId === tile.category_id;
            const isHovered = hoveredId === tile.category_id;
            const isDimmed = hoveredId !== null && !isHovered;

            const isLarge = innerW >= 130 && innerH >= 88;
            const isMedium = !isLarge && innerW >= 82 && innerH >= 52;
            const isSmall = !isLarge && !isMedium && innerW >= 48 && innerH >= 32;
            const radiusClass =
              innerW < 24 || innerH < 24 ? 'rounded-[4px]' : 'rounded-[8px]';
            const percentLabel = hidePercent
              ? '••%'
              : formatPercentBR(tile.percent);
            const smallPercentLabel = hidePercent
              ? '••%'
              : formatPercentBR(tile.percent, innerW >= 62 ? 2 : 1);

            return (
              <button
                key={tile.category_id}
                type="button"
                aria-label={`${tile.name}: ${formatMoneyMasked(tile.total_cents, privacyMode)} (${percentLabel})`}
                onClick={() => onSelectCategory(tile.category_id)}
                onMouseEnter={(event) => {
                  setHoveredId(tile.category_id);
                  const rect = containerRef.current?.getBoundingClientRect();
                  if (rect) {
                    setPointerPos({
                      x: event.clientX - rect.left,
                      y: event.clientY - rect.top,
                    });
                  }
                }}
                onMouseMove={(event) => {
                  const rect = containerRef.current?.getBoundingClientRect();
                  if (rect) {
                    setPointerPos({
                      x: event.clientX - rect.left,
                      y: event.clientY - rect.top,
                    });
                  }
                }}
                onFocus={() => setHoveredId(tile.category_id)}
                onBlur={() => setHoveredId(null)}
                className={cn(
                  'group absolute flex flex-col justify-between overflow-hidden text-left transition-all duration-150 focus:outline-none cursor-pointer',
                  radiusClass,
                  isDimmed && 'opacity-65',
                  isHovered && 'z-10 brightness-105',
                )}
                style={{
                  left: `${tile.x + TILE_GAP / 2}px`,
                  top: `${tile.y + TILE_GAP / 2}px`,
                  width: `${innerW}px`,
                  height: `${innerH}px`,
                  background: theme.background,
                  color: theme.textColor,
                  boxShadow: isHovered
                    ? 'inset 0 0 0 2px rgba(255,255,255,0.92), 0 4px 12px rgba(15,23,42,0.18)'
                    : isSelected
                      ? 'inset 0 0 0 2px rgba(255,255,255,0.85), inset 0 1px 0 rgba(255,255,255,0.28)'
                      : 'inset 0 1px 0 rgba(255,255,255,0.22)',
                }}
              >
                {isLarge && (
                  <div className="flex h-full w-full flex-col justify-between p-2.5">
                    <div className="flex items-start justify-between gap-1.5">
                      <span
                        className="truncate text-xs font-semibold leading-tight tracking-tight"
                        style={{ textShadow: theme.textShadow }}
                      >
                        {tile.name}
                      </span>
                      <span
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md"
                        style={{ backgroundColor: theme.chipBg }}
                      >
                        <CategoryIcon name={tile.icon} className="h-3 w-3" />
                      </span>
                    </div>

                    <div className="min-w-0">
                      <p
                        className={cn(
                          'truncate font-bold leading-none tracking-tight tabular-nums',
                          innerW >= 180 && innerH >= 115 ? 'text-xl' : 'text-base',
                        )}
                        style={{ textShadow: theme.textShadow }}
                      >
                        {percentLabel}
                      </p>
                      <p
                        className="mt-1 truncate text-[11px] font-medium tabular-nums"
                        style={{ color: theme.mutedTextColor }}
                      >
                        {privacyMode
                          ? formatMoneyMasked(tile.total_cents, true)
                          : innerW >= 165
                            ? formatCentsToBRL(tile.total_cents)
                            : formatCompactBRL(tile.total_cents)}
                      </p>
                    </div>
                  </div>
                )}

                {isMedium && (
                  <div className="flex h-full w-full flex-col justify-between p-2">
                    <span
                      className="truncate text-[11px] font-semibold leading-tight"
                      style={{ textShadow: theme.textShadow }}
                    >
                      {tile.name}
                    </span>
                    <span
                      className="truncate text-xs font-bold leading-none tabular-nums"
                      style={{ textShadow: theme.textShadow }}
                    >
                      {percentLabel}
                    </span>
                  </div>
                )}

                {isSmall && (
                  <div className="flex h-full w-full items-center justify-center px-1">
                    <span
                      className="truncate text-[10px] font-bold leading-none tabular-nums"
                      style={{ textShadow: theme.textShadow }}
                    >
                      {smallPercentLabel}
                    </span>
                  </div>
                )}
              </button>
            );
          })}

          {/* Tooltip flutuante rico no hover */}
          {hoveredItem && pointerPos && (
            <div
              role="tooltip"
              className="pointer-events-none absolute z-30 w-56 rounded-xl border border-slate-200/90 bg-white/95 p-3 text-xs shadow-xl backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95"
              style={{
                left: `${tooltipLeft}px`,
                top: `${tooltipTop}px`,
              }}
            >
              <div className="flex items-center gap-2">
                <span
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white shadow-2xs"
                  style={{ backgroundColor: hoveredItem.fillColor }}
                >
                  <CategoryIcon name={hoveredItem.icon} className="h-3.5 w-3.5" />
                </span>
                <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                  {hoveredItem.name}
                </span>
              </div>

              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatMoneyMasked(hoveredItem.total_cents, privacyMode)}
                </span>
                <span
                  className="rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums"
                  style={{
                    backgroundColor: withAlpha(hoveredItem.fillColor, '1F'),
                    color: hoveredItem.fillColor,
                  }}
                >
                  {hidePercent ? '••%' : formatPercentBR(hoveredItem.percent)}
                </span>
              </div>

              <p className="mt-1.5 border-t border-slate-100 pt-1.5 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                Clique para detalhar evolução
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Lista clicável compacta sincronizada com o Treemap */}
      <div className="max-h-[124px] overflow-y-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)] p-1.5">
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
          {sortedItems.map((cat) => {
            const isSelected = selectedCategoryId === cat.category_id;
            const isHovered = hoveredId === cat.category_id;

            return (
              <button
                key={cat.category_id}
                type="button"
                onMouseEnter={() => {
                  setHoveredId(cat.category_id);
                  setPointerPos(null);
                }}
                onMouseLeave={() => setHoveredId(null)}
                onFocus={() => setHoveredId(cat.category_id)}
                onBlur={() => setHoveredId(null)}
                onClick={() => onSelectCategory(cat.category_id)}
                className={cn(
                  'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors cursor-pointer',
                  isSelected
                    ? 'bg-[var(--surface-card)] shadow-xs ring-1 ring-blue-500/40 dark:ring-blue-400/40'
                    : isHovered
                      ? 'bg-[var(--surface-card)]/90'
                      : 'hover:bg-[var(--surface-card)]/75',
                )}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-white"
                    style={{ backgroundColor: cat.fillColor }}
                  >
                    <CategoryIcon name={cat.icon} className="h-3 w-3" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-slate-800 dark:text-slate-100">
                      {cat.name}
                    </p>
                    <MoneyValue
                      cents={cat.total_cents}
                      size="xs"
                      tone="muted"
                      className="text-[11px]"
                    />
                  </div>
                </div>
                <span
                  className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums"
                  style={{
                    backgroundColor: withAlpha(cat.fillColor, '1F'),
                    color: cat.fillColor,
                  }}
                >
                  {hidePercent ? '••%' : formatPercentBR(cat.percent)}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
