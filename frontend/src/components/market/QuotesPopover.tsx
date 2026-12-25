import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';

import { useToast } from '@/components/shared/ToastProvider';
import { Badge } from '@/components/ui/badge';
import { useMarketQuotes } from '@/hooks/useMarket';
import { getDomainTheme } from '@/lib/domainTheme';
import {
  formatFetchedAtBR,
  formatQuoteChange,
  formatQuotePrice,
} from '@/lib/marketFormat';
import { cn } from '@/lib/utils';
import type { QuoteItemOut } from '@/types/market';

function QuoteStatusTag({ item }: { item: QuoteItemOut }) {
  if (item.status === 'stale') {
    return (
      <Badge
        variant="warning"
        title={
          item.error_message ??
          'Exibindo última cotação em cache (fonte temporariamente indisponível).'
        }
        className="px-1.5 py-0 text-[10px] font-medium"
      >
        Cache
      </Badge>
    );
  }
  if (item.status === 'unavailable') {
    return (
      <Badge
        variant="secondary"
        title={
          item.error_message ?? 'Cotação temporariamente indisponível.'
        }
        className="px-1.5 py-0 text-[10px] font-medium"
      >
        Indisponível
      </Badge>
    );
  }
  return null;
}

function getChangeBadgeClasses(changePercent: number | null): string {
  if (changePercent === null || !Number.isFinite(changePercent)) {
    return 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400';
  }
  if (changePercent > 0.00005) {
    return 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300';
  }
  if (changePercent < -0.00005) {
    return 'bg-red-500/12 text-red-700 dark:bg-red-400/15 dark:text-red-300';
  }
  return 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';
}

export function QuotesPopover() {
  const [isOpen, setIsOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const marketTheme = getDomainTheme('market');
  const { toast } = useToast();

  // Consulta apenas quando aberto ou já cacheado (zero overhead no boot)
  const {
    data,
    isLoading,
    isFetching,
    isError,
    refetch,
    forceRefresh,
    isRefreshing,
  } = useMarketQuotes(isOpen);

  React.useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleRefresh = async () => {
    try {
      const fresh = await forceRefresh();
      if (fresh.partial_failure) {
        toast.info(
          'Cotações parcialmente atualizadas',
          'Alguns ativos exibiram cache ou ficaram indisponíveis.',
        );
      }
    } catch {
      toast.error(
        'Falha ao atualizar cotações',
        'Não foi possível consultar os provedores externos agora.',
      );
    }
  };

  const items = data?.items ?? [];
  const busy = isRefreshing || (isFetching && !isLoading);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label="Cotações de mercado"
        title="Cotações de mercado"
        className={cn(
          'flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer',
          isOpen
            ? marketTheme.pillActive
            : 'border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100',
        )}
      >
        <TrendingUp className="h-4 w-4 shrink-0" strokeWidth={2} />
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Cotações de mercado"
          className="absolute right-0 top-full z-40 mt-2 w-80 overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-card)] shadow-xl dark:shadow-2xl dark:shadow-black/40"
        >
          {/* Cabeçalho */}
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 py-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <TrendingUp
                  className={cn('h-4 w-4 shrink-0', marketTheme.text)}
                />
                <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Cotações de Mercado
                </h3>
              </div>
              <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
                <Clock className="h-3 w-3 shrink-0" />
                <span className="truncate">
                  {data?.updated_at
                    ? `Atualizado ${formatFetchedAtBR(data.updated_at)}`
                    : 'Consultando cotações...'}
                </span>
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={busy || isLoading}
              aria-label="Atualizar cotações"
              title="Atualizar agora"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subcard)] text-slate-600 transition-colors hover:text-slate-900 disabled:opacity-50 dark:text-slate-300 dark:hover:text-slate-100 cursor-pointer"
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', busy && 'animate-spin')}
              />
            </button>
          </div>

          {/* Lista de ativos */}
          <div className="p-3">
            {isLoading && items.length === 0 ? (
              <div className="space-y-2">
                {[0, 1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className="mf-shimmer flex items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)] px-3 py-2.5"
                  >
                    <div className="space-y-1.5">
                      <div className="h-3.5 w-24 rounded bg-slate-300/70 dark:bg-slate-700/80" />
                      <div className="h-2.5 w-14 rounded bg-slate-200/80 dark:bg-slate-800" />
                    </div>
                    <div className="space-y-1.5 text-right">
                      <div className="ml-auto h-3.5 w-20 rounded bg-slate-300/70 dark:bg-slate-700/80" />
                      <div className="ml-auto h-3 w-12 rounded-full bg-slate-200/80 dark:bg-slate-800" />
                    </div>
                  </div>
                ))}
              </div>
            ) : isError && items.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)] px-4 py-6 text-center">
                <AlertTriangle className="h-5 w-5 text-amber-500" />
                <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                  Não foi possível carregar as cotações.
                </p>
                <button
                  type="button"
                  onClick={() => void refetch()}
                  className={cn(
                    'mt-1 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                    marketTheme.cta,
                  )}
                >
                  Tentar novamente
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {items.map((item) => (
                  <div
                    key={item.code}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)] px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {item.name}
                        </span>
                        <QuoteStatusTag item={item} />
                      </div>
                      <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                        {item.code} · {item.source_name}
                      </p>
                    </div>

                    <div className="shrink-0 text-right">
                      <p
                        className={cn(
                          'text-sm font-semibold tabular-nums',
                          item.price === null
                            ? 'text-slate-400 dark:text-slate-500'
                            : 'text-slate-900 dark:text-slate-100',
                        )}
                      >
                        {formatQuotePrice(item.price, item.code, item.unit)}
                      </p>
                      <span
                        className={cn(
                          'mt-0.5 inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
                          getChangeBadgeClasses(item.change_percent),
                        )}
                      >
                        {formatQuoteChange(item.change_percent)}
                      </span>
                    </div>
                  </div>
                ))}

                {data?.partial_failure && (
                  <p className="flex items-center gap-1.5 px-1 pt-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      Algum provedor falhou; demais ativos atualizados
                      normalmente.
                    </span>
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Rodapé */}
          <div className="border-t border-[var(--border-hairline)] bg-[var(--surface-subcard)]/60 px-4 py-2.5">
            <Link
              to="/market"
              onClick={() => setIsOpen(false)}
              className={cn(
                'flex items-center justify-between text-xs font-semibold transition-opacity hover:opacity-80',
                marketTheme.text,
              )}
            >
              <span>Ver Indicadores Econômicos</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
