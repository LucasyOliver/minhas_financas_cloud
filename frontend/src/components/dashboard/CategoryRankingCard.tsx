import { BarChart3, ExternalLink, MoreHorizontal } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { EmptyState } from '@/components/shared/EmptyState';
import { formatMoneyMasked, MoneyValue } from '@/components/shared/MoneyValue';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatPercentBR } from '@/lib/currency';
import { useAppState } from '@/stores/appStore';
import type { DateReference } from '@/types/budgets';
import type { CategoryRankItemOut, ReportFilterIn } from '@/types/reports';

interface CategoryRankingCardProps {
  items: CategoryRankItemOut[];
  totalCents: number;
  year: number;
  month: number;
  dateReference: DateReference;
  includePending: boolean;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatAxisTick(cents: number): string {
  const value = cents / 100;
  if (value === 0) return '0';
  if (Math.abs(value) >= 1_000_000) {
    return `${(value / 1_000_000).toLocaleString('pt-BR', {
      maximumFractionDigits: 1,
    })} mi`;
  }
  if (Math.abs(value) >= 1_000) {
    return `${(value / 1_000).toLocaleString('pt-BR', {
      maximumFractionDigits: 1,
    })} mil`;
  }
  return value.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
}

function truncateLabel(text: string, maxLength = 13): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1)}…`;
}

interface BarTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: CategoryRankItemOut }>;
  privacyMode: boolean;
  hidePercent: boolean;
}

function RankingTooltip({
  active,
  payload,
  privacyMode,
  hidePercent,
}: BarTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0].payload;

  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
      <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
        <span
          className="h-2.5 w-2.5 rounded-full shrink-0"
          style={{ backgroundColor: item.color || '#2563EB' }}
        />
        <span>{item.name}</span>
      </div>
      <div className="mt-1 flex items-center justify-between gap-4 text-slate-600 dark:text-slate-300">
        <span className="font-semibold tabular-nums">
          {formatMoneyMasked(item.total_cents, privacyMode)}
        </span>
        <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium tabular-nums dark:bg-slate-800">
          {hidePercent ? '••%' : formatPercentBR(item.percent)}
        </span>
      </div>
    </div>
  );
}

interface CustomBarLabelProps {
  x?: number | string;
  y?: number | string;
  width?: number | string;
  height?: number | string;
  value?: number | string;
  isDark: boolean;
  hidePercent: boolean;
}

function CustomPercentLabel({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  value = 0,
  isDark,
  hidePercent,
}: CustomBarLabelProps) {
  const nx = Number(x);
  const ny = Number(y);
  const nw = Number(width);
  const nh = Number(height);
  const numVal = Number(value);
  const text = hidePercent ? '••%' : formatPercentBR(numVal);

  const fitsInside = nw >= 52;
  const textX = fitsInside ? nx + nw - 8 : nx + nw + 6;
  const textAnchor = fitsInside ? 'end' : 'start';
  const fill = fitsInside ? '#FFFFFF' : isDark ? '#CBD5E1' : '#475569';

  return (
    <text
      x={textX}
      y={ny + nh / 2}
      dy="0.35em"
      textAnchor={textAnchor}
      fill={fill}
      fontSize={11}
      fontWeight={600}
    >
      {text}
    </text>
  );
}

export function CategoryRankingCard({
  items,
  totalCents,
  year,
  month,
  dateReference,
  includePending,
}: CategoryRankingCardProps) {
  const navigate = useNavigate();
  const { theme, privacyMode, showPercentagesInPrivacy } = useAppState();
  const isDark = theme === 'dark';
  const hidePercent = privacyMode && !showPercentagesInPrivacy;

  const buildReportDetailFilter = (): ReportFilterIn => {
    const lastDay = new Date(year, month, 0).getDate();
    return {
      report_type: 'expense',
      date_start: `${year}-${pad2(month)}-01`,
      date_end: `${year}-${pad2(month)}-${pad2(lastDay)}`,
      date_reference: dateReference,
      status: includePending ? 'all' : 'effective',
      include_pending: includePending,
      recurrence_types: [],
      sort_by: 'amount_desc',
      group_by: 'category',
      chart_type: 'horizontal_bar',
      category_ids: [],
      tag_ids: [],
      account_ids: [],
      credit_card_ids: [],
      debit_only: false,
    };
  };

  const handleExpandReport = () => {
    navigate('/reports/detail', {
      state: { filter: buildReportDetailFilter() },
    });
  };

  const displayedItems = items.slice(0, 6);
  const shownSumCents = displayedItems.reduce(
    (sum, item) => sum + item.total_cents,
    0,
  );
  const effectiveTotalCents = totalCents > 0 ? totalCents : shownSumCents;
  const sharePercent =
    effectiveTotalCents > 0
      ? Math.min(100, (shownSumCents / effectiveTotalCents) * 100)
      : 0;

  const chartHeight = Math.max(176, displayedItems.length * 32 + 28);

  return (
    <Card className="flex h-full flex-col">
      <CardHeader className="pb-2">
        <CardTitle>Ranking categorias</CardTitle>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={handleExpandReport}
            title="Expandir relatório detalhado"
            aria-label="Expandir relatório detalhado"
          >
            <ExternalLink className="h-4 w-4 text-slate-500 dark:text-slate-400" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => navigate('/analytics')}
            title="Ver gráficos completos"
            aria-label="Ver gráficos completos"
          >
            <MoreHorizontal className="h-4 w-4 text-slate-500 dark:text-slate-400" />
          </Button>
        </div>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col justify-between pt-1">
        {displayedItems.length === 0 ? (
          <EmptyState
            compact
            domain="expenses"
            icon={<BarChart3 className="h-5 w-5" />}
            title="Sem despesas categorizadas"
            description="Adicione lançamentos de despesa neste período para visualizar o ranking."
          />
        ) : (
          <>
            <div style={{ height: chartHeight }} className="w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={displayedItems}
                  layout="vertical"
                  margin={{ top: 4, right: 44, left: 4, bottom: 4 }}
                  barCategoryGap="24%"
                >
                  <CartesianGrid
                    horizontal={false}
                    strokeDasharray="3 3"
                    stroke={isDark ? '#1E293B' : '#E2E8F0'}
                  />
                  <XAxis
                    type="number"
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(val: number) =>
                      privacyMode
                        ? formatMoneyMasked(val, true)
                        : formatAxisTick(val)
                    }
                    tick={{
                      fill: isDark ? '#94A3B8' : '#64748B',
                      fontSize: 11,
                    }}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={82}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(val: string) => truncateLabel(val, 12)}
                    tick={{
                      fill: isDark ? '#CBD5E1' : '#475569',
                      fontSize: 12,
                    }}
                  />
                  <Tooltip
                    content={
                      <RankingTooltip
                        privacyMode={privacyMode}
                        hidePercent={hidePercent}
                      />
                    }
                    cursor={{
                      fill: isDark
                        ? 'rgba(148, 163, 184, 0.08)'
                        : 'rgba(15, 23, 42, 0.04)',
                    }}
                  />
                  <Bar
                    dataKey="total_cents"
                    barSize={18}
                    radius={[0, 9, 9, 0]}
                    isAnimationActive={false}
                    className="cursor-pointer"
                    onClick={(entry) => {
                      const categoryId = (entry as unknown as CategoryRankItemOut)
                        ?.category_id;
                      if (typeof categoryId === 'number' && categoryId > 0) {
                        navigate(
                          `/transactions?category_id=${categoryId}&type=expense`,
                        );
                      } else {
                        handleExpandReport();
                      }
                    }}
                  >
                    {displayedItems.map((item) => (
                      <Cell
                        key={`${item.category_id}-${item.name}`}
                        fill={item.color || '#2563EB'}
                      />
                    ))}
                    <LabelList
                      dataKey="percent"
                      content={(props) => (
                        <CustomPercentLabel
                          x={props.x}
                          y={props.y}
                          width={props.width}
                          height={props.height}
                          value={props.value}
                          isDark={isDark}
                          hidePercent={hidePercent}
                        />
                      )}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <p
              className="mt-2 text-center text-xs text-[var(--text-secondary)]"
              title={
                privacyMode
                  ? 'Valores ocultos no modo privado'
                  : `Exibidas: ${formatMoneyMasked(shownSumCents, false)} de ${formatMoneyMasked(effectiveTotalCents, false)}`
              }
            >
              Essas categorias totalizam{' '}
              <MoneyValue cents={shownSumCents} size="xs" tone="default" />.
              Elas representam{' '}
              <span className="font-medium tabular-nums text-slate-700 dark:text-slate-200">
                {hidePercent ? '••%' : formatPercentBR(sharePercent)}
              </span>{' '}
              do total de{' '}
              <MoneyValue
                cents={effectiveTotalCents}
                size="xs"
                tone="default"
              />
              .
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
