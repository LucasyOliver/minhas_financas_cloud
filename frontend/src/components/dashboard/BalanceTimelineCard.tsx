import * as React from 'react';
import {
  ArrowDownLeft,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  LineChart as LineChartIcon,
  ListTree,
  PiggyBank,
  SlidersHorizontal,
  TrendingUp,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { formatMoneyMasked, MoneyValue } from '@/components/shared/MoneyValue';
import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';
import type { BalanceConfigOut } from '@/types/profiles';
import type {
  BalanceTimelineOut,
  SparklinePointOut,
  TransfersSummaryOut,
} from '@/types/reports';

interface BalanceTimelineCardProps {
  timeline: BalanceTimelineOut;
  transfersSummary: TransfersSummaryOut;
  balanceSparkline: SparklinePointOut[];
  heroIncomeCents: number;
  heroExpenseCents: number;
  balanceConfig: BalanceConfigOut;
  onOpenBreakdown: () => void;
  onOpenConfig: () => void;
}

function formatSparklineYAxisTick(cents: number): string {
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

function formatFullDateBR(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

interface SparklineTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: SparklinePointOut }>;
  privacyMode: boolean;
}

function SparklineTooltip({
  active,
  payload,
  privacyMode,
}: SparklineTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;

  const deltaToneClass = privacyMode
    ? 'text-slate-500 dark:text-slate-400'
    : point.delta_cents > 0
      ? 'text-emerald-600 dark:text-emerald-400'
      : point.delta_cents < 0
        ? 'text-red-600 dark:text-red-400'
        : 'text-slate-500 dark:text-slate-400';

  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
      <div className="mb-1 flex items-center justify-between gap-3">
        <span className="font-semibold text-slate-900 dark:text-slate-100">
          {point.label_weekday}, {formatFullDateBR(point.date)}
        </span>
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-500 dark:text-slate-400">Saldo</span>
          <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoneyMasked(point.balance_cents, privacyMode)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-500 dark:text-slate-400">
            Variação do dia
          </span>
          <span className={cn('font-semibold tabular-nums', deltaToneClass)}>
            {formatMoneyMasked(point.delta_cents, privacyMode, {
              signed: true,
            })}
          </span>
        </div>
      </div>
    </div>
  );
}

export function BalanceTimelineCard({
  timeline,
  transfersSummary,
  balanceSparkline,
  heroIncomeCents,
  heroExpenseCents,
  balanceConfig,
  onOpenBreakdown,
  onOpenConfig,
}: BalanceTimelineCardProps) {
  const navigate = useNavigate();
  const { theme, privacyMode } = useAppState();
  const isDark = theme === 'dark';

  const hasSaved = transfersSummary.saved_cents > 0;
  const hasWithdrawal = transfersSummary.withdrawal_cents > 0;
  const showSparkline = balanceConfig.sparkline_enabled;

  const sparklineTitle =
    balanceConfig.sparkline_period === 'current_week'
      ? 'Semana atual'
      : 'Últimos 7 dias';

  const sparklineXAxisKey =
    balanceConfig.sparkline_x_axis === 'weekdays'
      ? 'label_weekday'
      : 'label_month_day';

  const sparklineDateRefLabel =
    balanceConfig.sparkline_date_reference === 'transaction'
      ? 'Lançamento'
      : 'Vencimento';

  const yDomain = React.useMemo<[number, number] | ['auto', 'auto']>(() => {
    if (balanceSparkline.length === 0) return ['auto', 'auto'];
    let minVal = balanceSparkline[0].balance_cents;
    let maxVal = balanceSparkline[0].balance_cents;
    for (const pt of balanceSparkline) {
      if (pt.balance_cents < minVal) minVal = pt.balance_cents;
      if (pt.balance_cents > maxVal) maxVal = pt.balance_cents;
    }
    if (minVal === maxVal) {
      const pad = Math.max(Math.abs(minVal) * 0.1, 10000);
      return [minVal - pad, maxVal + pad];
    }
    const spread = maxVal - minVal;
    const pad = Math.round(spread * 0.14);
    return [minVal - pad, maxVal + pad];
  }, [balanceSparkline]);

  const secondaryMetrics =
    balanceConfig.hero_secondary_mode === 'income_expense' ? (
      <div className="grid grid-cols-2 gap-2.5">
        <div
          className="rounded-xl border border-white/15 bg-white/12 px-3.5 py-2.5 backdrop-blur-[2px] dark:border-blue-400/15 dark:bg-white/[0.06]"
          title={formatMoneyMasked(heroIncomeCents, privacyMode)}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-white/80 dark:text-slate-300">
            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-400/25 text-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-300">
              <ArrowUpRight className="h-3 w-3" />
            </span>
            <span className="truncate">Entradas</span>
          </div>
          <div className="mt-1 truncate">
            <MoneyValue
              cents={heroIncomeCents}
              size="md"
              tone="inherit"
              className="max-w-full truncate text-[15px] text-white dark:text-slate-100"
            />
          </div>
        </div>

        <div
          className="rounded-xl border border-white/15 bg-white/12 px-3.5 py-2.5 backdrop-blur-[2px] dark:border-blue-400/15 dark:bg-white/[0.06]"
          title={formatMoneyMasked(heroExpenseCents, privacyMode)}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-white/80 dark:text-slate-300">
            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-rose-400/25 text-rose-100 dark:bg-rose-500/20 dark:text-rose-300">
              <ArrowDownRight className="h-3 w-3" />
            </span>
            <span className="truncate">Saídas</span>
          </div>
          <div className="mt-1 truncate">
            <MoneyValue
              cents={heroExpenseCents}
              size="md"
              tone="inherit"
              className="max-w-full truncate text-[15px] text-white dark:text-slate-100"
            />
          </div>
        </div>
      </div>
    ) : (
      <div className="grid grid-cols-2 gap-2.5">
        <div
          className="rounded-xl border border-white/15 bg-white/12 px-3.5 py-2.5 backdrop-blur-[2px] dark:border-blue-400/15 dark:bg-white/[0.06]"
          title={formatMoneyMasked(timeline.opening_cents, privacyMode)}
        >
          <div className="flex items-center justify-between gap-1.5 text-[11px] font-medium text-white/80 dark:text-slate-300">
            <span className="truncate">Saldo inicial</span>
            {!balanceConfig.include_opening_balance && (
              <span className="shrink-0 rounded bg-white/15 px-1.5 py-0.25 text-[9px] font-semibold uppercase tracking-wide text-white/90 dark:bg-slate-800/80 dark:text-slate-300">
                Off
              </span>
            )}
          </div>
          <div className="mt-1 truncate">
            <MoneyValue
              cents={timeline.opening_cents}
              size="md"
              tone="inherit"
              className={cn(
                'max-w-full truncate text-[15px]',
                balanceConfig.include_opening_balance
                  ? 'text-white dark:text-slate-100'
                  : 'text-white/65 dark:text-slate-400',
              )}
            />
          </div>
        </div>

        <div
          className="rounded-xl border border-white/15 bg-white/12 px-3.5 py-2.5 backdrop-blur-[2px] dark:border-blue-400/15 dark:bg-white/[0.06]"
          title={formatMoneyMasked(timeline.projected_cents, privacyMode)}
        >
          <p className="truncate text-[11px] font-medium text-white/80 dark:text-slate-300">
            Saldo previsto
          </p>
          <div className="mt-1 truncate">
            <MoneyValue
              cents={timeline.projected_cents}
              size="md"
              tone="inherit"
              className="max-w-full truncate text-[15px] text-white dark:text-slate-100"
            />
          </div>
        </div>
      </div>
    );

  const transferBadges = (hasSaved || hasWithdrawal) && (
    <div className="flex flex-wrap items-center gap-2">
      {hasSaved && (
        <span
          className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/30 bg-emerald-400/20 px-2.5 py-0.5 text-[11px] font-medium text-emerald-50 dark:border-emerald-400/25 dark:bg-emerald-500/15 dark:text-emerald-300"
          title="Transferências para contas fora do saldo geral"
        >
          <PiggyBank className="h-3 w-3 shrink-0" />
          <span>Poupado:</span>
          <MoneyValue
            cents={transfersSummary.saved_cents}
            size="xs"
            tone="inherit"
            className="text-[11px]"
          />
        </span>
      )}
      {hasWithdrawal && (
        <span
          className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/35 bg-amber-400/20 px-2.5 py-0.5 text-[11px] font-medium text-amber-50 dark:border-amber-400/25 dark:bg-amber-500/15 dark:text-amber-300"
          title="Resgates vindos de contas fora do saldo geral"
        >
          <ArrowDownLeft className="h-3 w-3 shrink-0" />
          <span>Resgate:</span>
          <MoneyValue
            cents={transfersSummary.withdrawal_cents}
            size="xs"
            tone="inherit"
            className="text-[11px]"
          />
        </span>
      )}
    </div>
  );

  const actionBar = (
    <div className="flex flex-wrap items-center gap-2 pt-0.5">
      <button
        type="button"
        onClick={onOpenBreakdown}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/25 bg-white/15 px-3 text-xs font-medium text-white shadow-2xs transition-colors hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 dark:border-blue-400/25 dark:bg-blue-500/15 dark:text-blue-100 dark:hover:bg-blue-500/25 cursor-pointer"
      >
        <ListTree className="h-3.5 w-3.5 shrink-0" />
        <span>Detalhar saldo</span>
      </button>

      <button
        type="button"
        onClick={onOpenConfig}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 text-xs font-medium text-white/95 transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
      >
        <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
        <span>Configurar</span>
      </button>

      <button
        type="button"
        onClick={() => navigate('/analytics?tab=projection')}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 text-xs font-medium text-white/95 transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
      >
        <LineChartIcon className="h-3.5 w-3.5 shrink-0" />
        <span>Projeção 12m</span>
      </button>

      <button
        type="button"
        onClick={() => navigate('/accounts')}
        className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 dark:text-slate-300 dark:hover:bg-white/5 dark:hover:text-white cursor-pointer"
      >
        <span>Contas</span>
        <ArrowRight className="h-3.5 w-3.5 shrink-0" />
      </button>
    </div>
  );

  return (
    <section
      aria-label="Resumo do saldo"
      className={cn(
        'relative overflow-hidden rounded-2xl border p-5 shadow-xs transition-colors',
        'bg-gradient-to-br from-[#2A82D6] to-[#1D6FC2] text-white border-blue-600/20',
        'dark:from-slate-900 dark:via-[#10203B] dark:to-[#0E1A30] dark:border-blue-500/25 dark:text-slate-100',
      )}
    >
      {/* Brilho sutil decorativo */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-white/10 blur-3xl dark:bg-blue-500/10"
      />

      {showSparkline ? (
        <div className="relative z-10 grid grid-cols-1 items-center gap-5 lg:grid-cols-12">
          {/* Bloco Esquerdo: Valores & Ações */}
          <div className="flex flex-col gap-4 lg:col-span-6">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium tracking-wide text-white/85 dark:text-slate-300">
                  Saldo atual
                </span>
                {!balanceConfig.include_opening_balance && (
                  <span className="inline-flex items-center rounded-full border border-white/25 bg-white/15 px-2 py-0.5 text-[10px] font-semibold text-white dark:border-blue-400/25 dark:bg-blue-500/15 dark:text-blue-200">
                    Sem saldo inicial
                  </span>
                )}
              </div>

              <div
                className="mt-1 truncate"
                title={formatMoneyMasked(timeline.current_cents, privacyMode)}
              >
                <MoneyValue
                  cents={timeline.current_cents}
                  size="hero"
                  tone="inherit"
                  animateReveal={true}
                  className="max-w-full truncate text-white dark:text-white"
                />
              </div>
            </div>

            {secondaryMetrics}
            {transferBadges}
            {actionBar}
          </div>

          {/* Bloco Direito: Sparkline Integrado */}
          <div className="flex flex-col justify-between rounded-xl border border-white/15 bg-white/12 p-3.5 backdrop-blur-[2px] lg:col-span-6 dark:border-blue-400/15 dark:bg-slate-950/35">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-3.5 w-3.5 shrink-0 text-[#F5B73B]" />
                <span className="text-xs font-semibold text-white dark:text-slate-100">
                  {sparklineTitle}
                </span>
                {balanceConfig.sparkline_only_variable && (
                  <span className="inline-flex items-center rounded-full border border-amber-300/35 bg-amber-400/20 px-2 py-0.25 text-[10px] font-semibold text-amber-100 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-300">
                    Variáveis
                  </span>
                )}
              </div>
              <span className="text-[11px] text-white/70 dark:text-slate-400">
                Ref.: {sparklineDateRefLabel}
              </span>
            </div>

            {balanceSparkline.length === 0 ? (
              <div className="flex h-[124px] items-center justify-center rounded-lg border border-dashed border-white/15 text-xs text-white/70 dark:border-slate-700/70 dark:text-slate-400">
                Sem pontos suficientes para exibir a evolução.
              </div>
            ) : (
              <div className="h-[124px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={balanceSparkline}
                    margin={{
                      top: 8,
                      right: 12,
                      left: balanceConfig.sparkline_show_y_axis
                        ? privacyMode
                          ? 4
                          : -4
                        : 10,
                      bottom: 2,
                    }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke={
                        isDark
                          ? 'rgba(148, 163, 184, 0.14)'
                          : 'rgba(255, 255, 255, 0.16)'
                      }
                    />
                    <XAxis
                      dataKey={sparklineXAxisKey}
                      axisLine={false}
                      tickLine={false}
                      interval={0}
                      tick={{
                        fill: isDark
                          ? 'rgba(203, 213, 225, 0.85)'
                          : 'rgba(255, 255, 255, 0.85)',
                        fontSize: 11,
                      }}
                    />
                    <YAxis
                      hide={!balanceConfig.sparkline_show_y_axis}
                      domain={yDomain}
                      axisLine={false}
                      tickLine={false}
                      width={
                        balanceConfig.sparkline_show_y_axis
                          ? privacyMode
                            ? 62
                            : 52
                          : 0
                      }
                      tickCount={4}
                      tickFormatter={(val: number) =>
                        privacyMode
                          ? formatMoneyMasked(val, true)
                          : formatSparklineYAxisTick(val)
                      }
                      tick={{
                        fill: isDark
                          ? 'rgba(148, 163, 184, 0.85)'
                          : 'rgba(255, 255, 255, 0.8)',
                        fontSize: 10,
                      }}
                    />
                    <Tooltip
                      content={<SparklineTooltip privacyMode={privacyMode} />}
                      cursor={{
                        stroke: isDark
                          ? 'rgba(245, 183, 59, 0.35)'
                          : 'rgba(255, 255, 255, 0.35)',
                        strokeWidth: 1,
                        strokeDasharray: '3 3',
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="balance_cents"
                      stroke="#F5B73B"
                      strokeWidth={2.5}
                      dot={{
                        r: 3.5,
                        fill: '#F5B73B',
                        stroke: isDark ? '#0F1B33' : '#1E70C4',
                        strokeWidth: 1.5,
                      }}
                      activeDot={{
                        r: 5.5,
                        fill: '#FDE68A',
                        stroke: '#DF9A26',
                        strokeWidth: 2,
                      }}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Layout equilibrado quando o Sparkline está desativado */
        <div className="relative z-10 grid grid-cols-1 items-center gap-5 lg:grid-cols-12">
          <div className="flex flex-col gap-3 lg:col-span-6">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium tracking-wide text-white/85 dark:text-slate-300">
                  Saldo atual
                </span>
                {!balanceConfig.include_opening_balance && (
                  <span className="inline-flex items-center rounded-full border border-white/25 bg-white/15 px-2 py-0.5 text-[10px] font-semibold text-white dark:border-blue-400/25 dark:bg-blue-500/15 dark:text-blue-200">
                    Sem saldo inicial
                  </span>
                )}
              </div>
              <div
                className="mt-1 truncate"
                title={formatMoneyMasked(timeline.current_cents, privacyMode)}
              >
                <MoneyValue
                  cents={timeline.current_cents}
                  size="hero"
                  tone="inherit"
                  animateReveal={true}
                  className="max-w-full truncate text-white dark:text-white"
                />
              </div>
            </div>
            {actionBar}
          </div>

          <div className="flex flex-col gap-3 lg:col-span-6">
            {secondaryMetrics}
            {transferBadges}
          </div>
        </div>
      )}
    </section>
  );
}
