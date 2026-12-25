import * as React from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Calculator,
  Calendar,
  ChevronDown,
  Clock,
  ExternalLink,
  Landmark,
  Minus,
  RefreshCw,
  Table2,
  TrendingUp,
  WifiOff,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { EmptyState } from '@/components/shared/EmptyState';
import { PageHeaderAccent } from '@/components/shared/PageHeaderAccent';
import { useToast } from '@/components/shared/ToastProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  SubCard,
} from '@/components/ui/card';
import {
  useIndicatorDetail,
  useIndicatorsCatalog,
  useMarketQuotes,
} from '@/hooks/useMarket';
import { getDomainTheme } from '@/lib/domainTheme';
import {
  CATEGORY_LABELS,
  formatChartAxisDate,
  formatFetchedAtBR,
  formatIndicatorAxisTick,
  formatIndicatorValue,
  formatIndicatorVariation,
  formatIsoDateBR,
  formatQuoteChange,
  formatQuotePrice,
  PERIOD_LABELS,
} from '@/lib/marketFormat';
import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';
import type {
  IndicatorCategoryFilter,
  IndicatorPeriod,
  QuoteItemOut,
} from '@/types/market';

const CATEGORY_CHIPS: Array<{ value: IndicatorCategoryFilter; label: string }> =
  [
    { value: 'all', label: 'Todos' },
    { value: 'juros', label: 'Juros' },
    { value: 'inflacao', label: 'Inflação' },
    { value: 'cambio', label: 'Câmbio' },
  ];

const PERIOD_OPTIONS: Array<{ value: IndicatorPeriod; label: string }> = [
  { value: '3m', label: '3 meses' },
  { value: '6m', label: '6 meses' },
  { value: '1y', label: '1 ano' },
  { value: '5y', label: '5 anos' },
];

interface IndicatorChartRow {
  date: string;
  axisLabel: string;
  dateBR: string;
  value: number;
  stepDelta: number | null;
}

interface IndicatorTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: IndicatorChartRow }>;
  unit: string;
  variationUnit: string;
}

function IndicatorChartTooltip({
  active,
  payload,
  unit,
  variationUnit,
}: IndicatorTooltipProps) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }
  const row = payload[0].payload;
  const deltaTone =
    row.stepDelta === null || Math.abs(row.stepDelta) < 0.00005
      ? 'text-[var(--text-secondary)]'
      : row.stepDelta > 0
        ? 'text-emerald-600 dark:text-emerald-400'
        : 'text-red-600 dark:text-red-400';

  return (
    <div className="min-w-[175px] rounded-xl border border-slate-200/90 bg-white/95 px-3 py-2.5 text-xs shadow-lg backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95">
      <p className="font-medium text-[var(--text-secondary)]">{row.dateBR}</p>
      <p className="mt-1 text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
        {formatIndicatorValue(row.value, unit)}
      </p>
      {row.stepDelta !== null && (
        <p className={cn('mt-0.5 text-[11px] font-medium tabular-nums', deltaTone)}>
          {formatIndicatorVariation(row.stepDelta, variationUnit)} vs. anterior
        </p>
      )}
    </div>
  );
}

function getVariationBadgeTone(variation: number | null): {
  pillClass: string;
  Icon: React.ComponentType<{ className?: string }>;
} {
  if (variation === null || Math.abs(variation) < 0.00005) {
    return {
      pillClass:
        'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
      Icon: Minus,
    };
  }
  if (variation > 0) {
    return {
      pillClass:
        'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300',
      Icon: ArrowUpRight,
    };
  }
  return {
    pillClass:
      'bg-red-500/12 text-red-700 dark:bg-red-400/15 dark:text-red-300',
    Icon: ArrowDownRight,
  };
}

function QuoteStatusPill({ item }: { item: QuoteItemOut }) {
  if (item.status === 'stale') {
    return (
      <Badge
        variant="warning"
        title={
          item.error_message ??
          'Dados em cache — fonte externa temporariamente indisponível.'
        }
        className="px-2 py-0.5 text-[10px]"
      >
        Cache
      </Badge>
    );
  }
  if (item.status === 'unavailable') {
    return (
      <Badge
        variant="secondary"
        title={item.error_message ?? 'Ativo temporariamente indisponível.'}
        className="px-2 py-0.5 text-[10px]"
      >
        Indisponível
      </Badge>
    );
  }
  return null;
}

function IndicatorDetailSkeleton() {
  return (
    <div className="space-y-5">
      <Card className="p-5">
        <div className="mf-shimmer space-y-4 rounded-xl">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-2">
              <div className="h-3.5 w-28 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-9 w-48 rounded-lg bg-slate-200 dark:bg-slate-800" />
              <div className="h-3 w-40 rounded bg-slate-200/80 dark:bg-slate-800/80" />
            </div>
            <div className="h-7 w-24 rounded-full bg-slate-200 dark:bg-slate-800" />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-16 rounded-xl bg-slate-200/75 dark:bg-slate-800/80"
              />
            ))}
          </div>
        </div>
      </Card>

      <Card className="p-5">
        <div className="mf-shimmer space-y-4 rounded-xl">
          <div className="flex items-center justify-between">
            <div className="h-4 w-52 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-3 w-20 rounded bg-slate-200/80 dark:bg-slate-800/80" />
          </div>
          <div className="h-[280px] rounded-xl bg-slate-200/65 dark:bg-slate-800/70" />
        </div>
      </Card>
    </div>
  );
}

export function IndicatorsPage() {
  const { theme, calculatorOpen, toggleCalculator } = useAppState();
  const { toast } = useToast();
  const marketTheme = getDomainTheme('market');
  const isDark = theme === 'dark';

  const [category, setCategory] =
    React.useState<IndicatorCategoryFilter>('all');
  const [selectedCode, setSelectedCode] = React.useState<string>('selic');
  const [period, setPeriod] = React.useState<IndicatorPeriod>('1y');
  const [tableOpen, setTableOpen] = React.useState<boolean>(false);

  const catalogQuery = useIndicatorsCatalog(category);
  const catalogItems = catalogQuery.data?.items ?? [];

  // Garante que o indicador selecionado pertence à categoria ativa
  React.useEffect(() => {
    if (catalogItems.length === 0) return;
    const stillVisible = catalogItems.some(
      (item) => item.code === selectedCode,
    );
    if (!stillVisible) {
      setSelectedCode(catalogItems[0].code);
    }
  }, [catalogItems, selectedCode]);

  const detailQuery = useIndicatorDetail(selectedCode, period);
  const quotesQuery = useMarketQuotes(true);

  const detail = detailQuery.data;
  const points = detail?.points ?? [];

  // Decide se o eixo X deve mostrar DD/MM (séries diárias em janelas curtas) ou MM/AA
  const useDayMonthAxis = React.useMemo(() => {
    if (period !== '3m' && period !== '6m') {
      return false;
    }
    const monthsSeen = new Set<string>();
    for (const pt of points) {
      const ym = pt.date.slice(0, 7);
      if (monthsSeen.has(ym)) {
        return true;
      }
      monthsSeen.add(ym);
    }
    return false;
  }, [period, points]);

  const chartRows = React.useMemo<IndicatorChartRow[]>(() => {
    const variationUnit = detail?.variation_unit ?? 'p.p.';
    return points.map((pt, idx) => {
      let stepDelta: number | null = null;
      if (idx > 0) {
        const prevVal = points[idx - 1].value;
        if (variationUnit === '%') {
          stepDelta = prevVal !== 0 ? ((pt.value - prevVal) / prevVal) * 100 : null;
        } else {
          stepDelta = pt.value - prevVal;
        }
      }
      return {
        date: pt.date,
        axisLabel: formatChartAxisDate(pt.date, useDayMonthAxis),
        dateBR: formatIsoDateBR(pt.date),
        value: pt.value,
        stepDelta,
      };
    });
  }, [detail?.variation_unit, points, useDayMonthAxis]);

  const reversedTableRows = React.useMemo(
    () => [...chartRows].reverse(),
    [chartRows],
  );

  // Domínio Y com folga suave para séries constantes (ex.: Selic estável)
  const yDomain = React.useMemo<[number, number] | ['auto', 'auto']>(() => {
    if (points.length === 0) {
      return ['auto', 'auto'];
    }
    let min = points[0].value;
    let max = points[0].value;
    for (const pt of points) {
      if (pt.value < min) min = pt.value;
      if (pt.value > max) max = pt.value;
    }
    if (min === max) {
      const pad = Math.max(Math.abs(min) * 0.05, 0.25);
      return [
        Number((min - pad).toFixed(4)),
        Number((max + pad).toFixed(4)),
      ];
    }
    const pad = (max - min) * 0.1;
    return [
      Number((min - pad).toFixed(4)),
      Number((max + pad).toFixed(4)),
    ];
  }, [points]);

  const handleRefreshIndicator = async () => {
    try {
      const fresh = await detailQuery.forceRefresh();
      if (!fresh) return;
      if (fresh.status === 'stale') {
        toast.info(
          'Dados em cache exibidos',
          'O Banco Central não respondeu agora; mantivemos os últimos dados salvos.',
        );
      } else if (fresh.status === 'unavailable') {
        toast.error(
          'Indicador temporariamente indisponível',
          fresh.error_message ?? 'Tente novamente em alguns instantes.',
        );
      } else {
        toast.success('Indicador atualizado', fresh.name);
      }
    } catch {
      toast.error(
        'Erro ao atualizar indicador',
        'Não foi possível consultar o Banco Central agora.',
      );
    }
  };

  const handleRefreshQuotes = async () => {
    try {
      const fresh = await quotesQuery.forceRefresh();
      if (fresh.partial_failure) {
        toast.info(
          'Cotações atualizadas parcialmente',
          'Alguns ativos exibiram cache ou ficaram indisponíveis sem afetar os demais.',
        );
      } else {
        toast.success('Cotações atualizadas');
      }
    } catch {
      toast.error(
        'Erro ao atualizar cotações',
        'Não foi possível consultar os provedores de mercado agora.',
      );
    }
  };

  const lineStroke = isDark ? '#60A5FA' : '#2563EB';
  const gridStroke = isDark
    ? 'rgba(148, 163, 184, 0.14)'
    : 'rgba(15, 23, 42, 0.08)';
  const axisColor = isDark ? '#94A3B8' : '#64748B';

  const isIndicatorBusy =
    detailQuery.isRefreshing ||
    (detailQuery.isFetching && !detailQuery.isLoading);
  const isQuotesBusy =
    quotesQuery.isRefreshing ||
    (quotesQuery.isFetching && !quotesQuery.isLoading);

  const isUnavailableEmpty =
    !detailQuery.isLoading &&
    ((detail?.status === 'unavailable' && points.length === 0) ||
      (detailQuery.isError && !detail));

  const variationTone = getVariationBadgeTone(detail?.period_variation ?? null);
  const VariationIcon = variationTone.Icon;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {/* Cabeçalho da página */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-stretch gap-3">
          <PageHeaderAccent domain="market" />
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Indicadores Econômicos
            </h1>
            <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
              Séries oficiais do Banco Central (SGS) e cotações de mercado em
              tempo real.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleRefreshIndicator()}
            disabled={isIndicatorBusy || detailQuery.isLoading}
          >
            <RefreshCw
              className={cn('h-3.5 w-3.5', isIndicatorBusy && 'animate-spin')}
            />
            <span>Atualizar</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={toggleCalculator}
            title="Abrir/fechar Calculadora rápida (Shift+K)"
            className={cn(
              calculatorOpen && marketTheme.pillActive,
            )}
          >
            <Calculator className="h-3.5 w-3.5" />
            <span>Calculadora</span>
          </Button>
        </div>
      </div>

      {/* Filtros de Categoria, Indicador e Período */}
      <Card className="p-4">
        <div className="flex flex-col gap-4">
          {/* Linha superior: Chips de categoria + Seletor de período */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Filtrar indicadores por categoria"
              className="flex flex-wrap items-center gap-1.5"
            >
              {CATEGORY_CHIPS.map((chip) => {
                const active = category === chip.value;
                return (
                  <button
                    key={chip.value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setCategory(chip.value)}
                    className={cn(
                      'rounded-full border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                      active
                        ? marketTheme.pillActive
                        : 'border-transparent bg-[var(--surface-subcard)] text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100',
                    )}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            <div
              role="group"
              aria-label="Período da série histórica"
              className="flex items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)] p-1"
            >
              {PERIOD_OPTIONS.map((opt) => {
                const active = period === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPeriod(opt.value)}
                    className={cn(
                      'rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                      active
                        ? marketTheme.pillActive
                        : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100',
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Barra de seleção de indicador */}
          <div className="flex flex-wrap items-stretch gap-2">
            {catalogQuery.isLoading && catalogItems.length === 0 ? (
              [0, 1, 2, 3, 4, 5, 6].map((idx) => (
                <div
                  key={idx}
                  className="mf-shimmer h-12 w-32 rounded-xl bg-slate-200/75 dark:bg-slate-800/80"
                />
              ))
            ) : (
              catalogItems.map((item) => {
                const active = item.code === selectedCode;
                return (
                  <button
                    key={item.code}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedCode(item.code)}
                    className={cn(
                      'flex min-w-[132px] flex-col items-start justify-between rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer',
                      active
                        ? marketTheme.pillActive
                        : 'border-[var(--border-hairline)] bg-[var(--surface-subcard)]/70 text-slate-700 hover:bg-[var(--surface-subcard)] dark:text-slate-200',
                    )}
                  >
                    <span className="text-xs font-semibold leading-snug">
                      {item.name}
                    </span>
                    <span
                      className={cn(
                        'mt-0.5 text-[11px] tabular-nums',
                        active
                          ? 'opacity-90'
                          : 'text-[var(--text-secondary)]',
                      )}
                    >
                      {item.cached_latest_value !== null
                        ? formatIndicatorValue(
                            item.cached_latest_value,
                            item.unit,
                          )
                        : CATEGORY_LABELS[item.category]}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </Card>

      {/* Layout Desktop em 2 colunas */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Coluna Principal (8 cols) */}
        <div className="space-y-5 xl:col-span-8">
          {detailQuery.isLoading && !detail ? (
            <IndicatorDetailSkeleton />
          ) : isUnavailableEmpty ? (
            <Card>
              <EmptyState
                domain="market"
                icon={<WifiOff className="h-5 w-5" />}
                title="Indicador temporariamente indisponível"
                description={
                  detail?.error_message ??
                  'Não foi possível obter os dados oficiais do Banco Central (SGS) neste momento e não há histórico em cache para este período.'
                }
                actionLabel="Tentar novamente"
                onAction={() => void handleRefreshIndicator()}
              />
            </Card>
          ) : detail ? (
            <>
              {/* Card Última Divulgação */}
              <Card>
                <CardHeader className="flex-wrap items-start gap-3 pb-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                        Última divulgação
                      </span>
                      <Badge variant="secondary" className="text-[11px]">
                        {CATEGORY_LABELS[detail.category]}
                      </Badge>
                      <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                        SGS #{detail.series_id}
                      </span>
                    </div>
                    <CardTitle className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                      {detail.name}
                    </CardTitle>
                  </div>

                  {detail.status === 'stale' && (
                    <Badge
                      variant="warning"
                      title={
                        detail.error_message ??
                        'A consulta ao Banco Central falhou; exibindo último registro em cache.'
                      }
                      className="gap-1.5 px-2.5 py-1 text-xs"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                      <span>Dados em cache (offline)</span>
                    </Badge>
                  )}
                </CardHeader>

                <CardContent className="space-y-4">
                  {/* Aviso suave quando em cache stale */}
                  {detail.status === 'stale' && (
                    <div
                      role="status"
                      className="flex items-start gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200"
                    >
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                      <p className="leading-relaxed">
                        {detail.error_message ??
                          'Não foi possível consultar o Banco Central agora. Exibindo os últimos dados salvos em cache.'}
                      </p>
                    </div>
                  )}

                  {/* Valor principal + Variação no período */}
                  <div className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                      <p className="text-3xl font-bold tracking-tight tabular-nums text-slate-900 sm:text-4xl dark:text-slate-100">
                        {formatIndicatorValue(detail.latest_value, detail.unit)}
                      </p>
                      <p className="mt-1 flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                        <Calendar className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          Referência:{' '}
                          <strong className="font-medium text-slate-700 dark:text-slate-200">
                            {formatIsoDateBR(detail.latest_date)}
                          </strong>
                        </span>
                      </p>
                    </div>

                    <div className="flex flex-col items-start gap-1 sm:items-end">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums',
                          variationTone.pillClass,
                        )}
                      >
                        <VariationIcon className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {formatIndicatorVariation(
                            detail.period_variation,
                            detail.variation_unit,
                          )}
                        </span>
                      </span>
                      <span className="text-[11px] text-[var(--text-secondary)]">
                        Variação em {PERIOD_LABELS[detail.period]}
                      </span>
                    </div>
                  </div>

                  {/* Métricas do período em SubCards */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <SubCard className="p-3">
                      <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                        Mínima ({PERIOD_LABELS[detail.period]})
                      </p>
                      <p className="mt-1 text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatIndicatorValue(detail.min_value, detail.unit)}
                      </p>
                    </SubCard>

                    <SubCard className="p-3">
                      <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                        Máxima ({PERIOD_LABELS[detail.period]})
                      </p>
                      <p className="mt-1 text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatIndicatorValue(detail.max_value, detail.unit)}
                      </p>
                    </SubCard>

                    <SubCard className="p-3">
                      <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                        Divulgação anterior
                      </p>
                      <p className="mt-1 text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatIndicatorValue(
                          detail.previous_value,
                          detail.unit,
                        )}
                      </p>
                    </SubCard>

                    <SubCard className="p-3">
                      <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                        Consultado em
                      </p>
                      <p className="mt-1 truncate text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                        {formatFetchedAtBR(detail.fetched_at)}
                      </p>
                    </SubCard>
                  </div>

                  {/* Descrição + Fonte oficial */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3 text-xs">
                    <p className="max-w-xl leading-relaxed text-[var(--text-secondary)]">
                      {detail.description}
                    </p>
                    <a
                      href={detail.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={cn(
                        'inline-flex shrink-0 items-center gap-1 font-medium hover:underline',
                        marketTheme.text,
                      )}
                    >
                      <span>Fonte: {detail.source_name}</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </CardContent>
              </Card>

              {/* Card Gráfico Step-Line + Accordion de Tabela */}
              <Card>
                <CardHeader className="pb-2">
                  <div>
                    <CardTitle className="text-[15px] font-semibold">
                      Série histórica — {detail.name}
                    </CardTitle>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      Evolução em degraus (step-line) nos últimos{' '}
                      {PERIOD_LABELS[detail.period]} · {points.length}{' '}
                      {points.length === 1 ? 'registro' : 'registros'}
                    </p>
                  </div>
                  {isIndicatorBusy && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      <span>Atualizando...</span>
                    </span>
                  )}
                </CardHeader>

                <CardContent className="space-y-4">
                  {points.length === 0 ? (
                    <EmptyState
                      compact
                      domain="market"
                      title="Sem pontos para o período"
                      description="O Banco Central não retornou registros para esta janela de tempo."
                    />
                  ) : (
                    <div className="h-[300px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={chartRows}
                          margin={{ top: 10, right: 14, left: 4, bottom: 4 }}
                        >
                          <CartesianGrid
                            vertical={false}
                            strokeDasharray="3 4"
                            stroke={gridStroke}
                          />
                          <XAxis
                            dataKey="axisLabel"
                            tick={{ fill: axisColor, fontSize: 11 }}
                            tickLine={false}
                            axisLine={false}
                            minTickGap={28}
                          />
                          <YAxis
                            domain={yDomain}
                            tick={{ fill: axisColor, fontSize: 11 }}
                            tickLine={false}
                            axisLine={false}
                            width={70}
                            tickFormatter={(val: number) =>
                              formatIndicatorAxisTick(val, detail.unit)
                            }
                          />
                          <Tooltip
                            content={
                              <IndicatorChartTooltip
                                unit={detail.unit}
                                variationUnit={detail.variation_unit}
                              />
                            }
                          />
                          <Line
                            type="stepAfter"
                            dataKey="value"
                            stroke={lineStroke}
                            strokeWidth={2.5}
                            dot={false}
                            activeDot={{
                              r: 5,
                              fill: lineStroke,
                              stroke: isDark ? '#111827' : '#FFFFFF',
                              strokeWidth: 2,
                            }}
                            isAnimationActive={false}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  )}

                  {/* Accordion Mostrar tabela / Ocultar tabela */}
                  {points.length > 0 && (
                    <div className="border-t border-[var(--border-hairline)] pt-3">
                      <button
                        type="button"
                        onClick={() => setTableOpen((prev) => !prev)}
                        aria-expanded={tableOpen}
                        className="flex w-full items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)]/70 px-3.5 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-[var(--surface-subcard)] dark:text-slate-200 cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <Table2 className={cn('h-4 w-4', marketTheme.text)} />
                          <span>
                            {tableOpen ? 'Ocultar tabela' : 'Mostrar tabela'}
                          </span>
                          <span className="font-normal text-[var(--text-secondary)]">
                            ({reversedTableRows.length} registros)
                          </span>
                        </span>
                        <ChevronDown
                          className={cn(
                            'h-4 w-4 text-[var(--text-secondary)] transition-transform duration-200',
                            tableOpen && 'rotate-180',
                          )}
                        />
                      </button>

                      {tableOpen && (
                        <div className="mt-3 max-h-80 overflow-y-auto rounded-xl border border-[var(--border-hairline)]">
                          <table className="w-full border-collapse text-left text-xs">
                            <thead className="sticky top-0 z-10 border-b border-[var(--border-hairline)] bg-[var(--surface-subcard)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                              <tr>
                                <th className="px-4 py-2.5">Data</th>
                                <th className="px-4 py-2.5 text-right">
                                  Valor
                                </th>
                                <th className="px-4 py-2.5 text-right">
                                  Variação vs. anterior
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--border-hairline)] bg-[var(--surface-card)]">
                              {reversedTableRows.map((row) => {
                                const deltaClass =
                                  row.stepDelta === null ||
                                  Math.abs(row.stepDelta) < 0.00005
                                    ? 'text-[var(--text-secondary)]'
                                    : row.stepDelta > 0
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-red-600 dark:text-red-400';

                                return (
                                  <tr
                                    key={row.date}
                                    className="transition-colors hover:bg-[var(--surface-subcard)]/50"
                                  >
                                    <td className="px-4 py-2 font-medium tabular-nums text-slate-700 dark:text-slate-300">
                                      {row.dateBR}
                                    </td>
                                    <td className="px-4 py-2 text-right font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                                      {formatIndicatorValue(
                                        row.value,
                                        detail.unit,
                                      )}
                                    </td>
                                    <td
                                      className={cn(
                                        'px-4 py-2 text-right font-medium tabular-nums',
                                        deltaClass,
                                      )}
                                    >
                                      {formatIndicatorVariation(
                                        row.stepDelta,
                                        detail.variation_unit,
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          ) : null}
        </div>

        {/* Coluna Lateral (4 cols): Cotações de Mercado */}
        <div className="space-y-5 xl:col-span-4">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    'flex h-8 w-8 items-center justify-center rounded-xl',
                    marketTheme.badge,
                  )}
                >
                  <TrendingUp className="h-4 w-4" />
                </span>
                <div>
                  <CardTitle className="text-[15px] font-semibold">
                    Cotações de Mercado
                  </CardTitle>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Moedas, cripto e bolsa isolados
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleRefreshQuotes()}
                disabled={isQuotesBusy || quotesQuery.isLoading}
                aria-label="Atualizar cotações de mercado"
                title="Atualizar cotações"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subcard)] text-slate-600 transition-colors hover:text-slate-900 disabled:opacity-50 dark:text-slate-300 dark:hover:text-slate-100 cursor-pointer"
              >
                <RefreshCw
                  className={cn('h-3.5 w-3.5', isQuotesBusy && 'animate-spin')}
                />
              </button>
            </CardHeader>

            <CardContent className="space-y-3">
              {quotesQuery.isLoading && !quotesQuery.data ? (
                <div className="space-y-2.5">
                  {[0, 1, 2, 3].map((idx) => (
                    <div
                      key={idx}
                      className="mf-shimmer h-[70px] rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)]"
                    />
                  ))}
                </div>
              ) : quotesQuery.isError && !quotesQuery.data ? (
                <EmptyState
                  compact
                  domain="market"
                  title="Cotações indisponíveis"
                  description="Não foi possível carregar as cotações agora."
                  actionLabel="Tentar novamente"
                  onAction={() => void quotesQuery.refetch()}
                />
              ) : (
                <>
                  <div className="space-y-2.5">
                    {(quotesQuery.data?.items ?? []).map((item) => {
                      const changeTone =
                        item.change_percent === null ||
                        Math.abs(item.change_percent) < 0.00005
                          ? 'bg-slate-200/70 text-slate-600 dark:bg-slate-700/70 dark:text-slate-300'
                          : item.change_percent > 0
                            ? 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300'
                            : 'bg-red-500/12 text-red-700 dark:bg-red-400/15 dark:text-red-300';

                      return (
                        <SubCard
                          key={item.code}
                          className="flex items-center justify-between gap-3 p-3.5"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                                {item.code}
                              </span>
                              <span className="truncate text-xs font-medium text-slate-700 dark:text-slate-300">
                                {item.name}
                              </span>
                              <QuoteStatusPill item={item} />
                            </div>
                            <p className="text-[11px] text-[var(--text-secondary)]">
                              Fonte: {item.source_name}
                              {item.fetched_at
                                ? ` · ${formatFetchedAtBR(item.fetched_at)}`
                                : ''}
                            </p>
                          </div>

                          <div className="shrink-0 text-right">
                            <p
                              className={cn(
                                'text-sm font-bold tabular-nums',
                                item.price === null
                                  ? 'text-slate-400 dark:text-slate-500'
                                  : 'text-slate-900 dark:text-slate-100',
                              )}
                            >
                              {formatQuotePrice(
                                item.price,
                                item.code,
                                item.unit,
                              )}
                            </p>
                            <span
                              className={cn(
                                'mt-1 inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums',
                                changeTone,
                              )}
                            >
                              {formatQuoteChange(item.change_percent)}
                            </span>
                          </div>
                        </SubCard>
                      );
                    })}
                  </div>

                  {quotesQuery.data?.partial_failure && (
                    <div className="flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                      <span>
                        Um ou mais ativos estão usando cache ou ficaram
                        indisponíveis sem impactar os demais.
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between border-t border-[var(--border-hairline)] pt-2.5 text-[11px] text-[var(--text-secondary)]">
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      <span>Atualizado em</span>
                    </span>
                    <span className="font-medium tabular-nums">
                      {formatFetchedAtBR(quotesQuery.data?.updated_at ?? null)}
                    </span>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* Card informativo compacto */}
          <Card className="p-4">
            <div className="flex items-start gap-3">
              <span
                className={cn(
                  'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl',
                  marketTheme.badge,
                )}
              >
                <Landmark className="h-4 w-4" />
              </span>
              <div className="space-y-1 text-xs">
                <p className="font-semibold text-slate-800 dark:text-slate-100">
                  Cálculo rápido no desktop
                </p>
                <p className="leading-relaxed text-[var(--text-secondary)]">
                  Pressione{' '}
                  <kbd className="rounded border border-[var(--border-hairline)] bg-[var(--surface-subcard)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700 dark:text-slate-200">
                    Shift + K
                  </kbd>{' '}
                  em qualquer tela para abrir a calculadora flutuante e simular
                  rendimentos ou conversões de câmbio.
                </p>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
