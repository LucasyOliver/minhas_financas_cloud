import { ArrowRight, CreditCard } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { EmptyState } from '@/components/shared/EmptyState';
import { formatMoneyMasked, MoneyValue } from '@/components/shared/MoneyValue';
import { Badge, type BadgeProps } from '@/components/ui/badge';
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
import type {
  DashboardCardInvoiceStatus,
  DashboardCardsTotalsOut,
} from '@/types/reports';

interface CardsTotalsCardProps {
  data: DashboardCardsTotalsOut;
}

const INVOICE_STATUS_META: Record<
  DashboardCardInvoiceStatus,
  { label: string; variant: BadgeProps['variant'] }
> = {
  open: { label: 'Aberta', variant: 'default' },
  closed: { label: 'Fechada', variant: 'warning' },
  partial: { label: 'Parcial', variant: 'warning' },
  paid: { label: 'Paga', variant: 'success' },
  none: { label: 'Sem fatura', variant: 'secondary' },
};

function resolveUtilizationTone(percent: number) {
  if (percent >= 90) {
    return {
      track:
        'bg-red-500/12 ring-1 ring-inset ring-red-500/25 dark:bg-red-500/18 dark:ring-red-400/25',
      fill: 'bg-red-500/85 dark:bg-red-500/80',
      labelOnTrack: 'text-red-900 dark:text-red-200',
      labelOnFill: 'text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.28)]',
    };
  }
  if (percent >= 70) {
    return {
      track:
        'bg-amber-500/15 ring-1 ring-inset ring-amber-500/25 dark:bg-amber-500/18 dark:ring-amber-400/25',
      fill: 'bg-amber-400/90 dark:bg-amber-500/85',
      labelOnTrack: 'text-amber-950 dark:text-amber-200',
      labelOnFill: 'text-amber-950 dark:text-slate-950',
    };
  }
  return {
    track:
      'bg-violet-500/12 ring-1 ring-inset ring-violet-500/20 dark:bg-violet-500/15 dark:ring-violet-400/20',
    fill: 'bg-violet-600/85 dark:bg-violet-500/85',
    labelOnTrack: 'text-violet-900 dark:text-violet-200',
    labelOnFill: 'text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.28)]',
  };
}

export function CardsTotalsCard({ data }: CardsTotalsCardProps) {
  const navigate = useNavigate();
  const { privacyMode, showPercentagesInPrivacy } = useAppState();
  const hidePercent = privacyMode && !showPercentagesInPrivacy;

  const rawUtilization = Number.isFinite(data.utilization_percent)
    ? data.utilization_percent
    : 0;
  const clampedUtilization = Math.min(100, Math.max(0, rawUtilization));
  const barStyles = resolveUtilizationTone(rawUtilization);
  const displayPercent = hidePercent ? '••%' : formatPercentBR(rawUtilization);

  const isInOverlapZone = clampedUtilization >= 66 && clampedUtilization < 88;
  const isCoveredByFill = clampedUtilization >= 88;

  const visibleCards = data.cards.slice(0, 5);
  const remainingCardsCount = Math.max(
    0,
    data.active_cards_count - visibleCards.length,
  );

  return (
    <Card className="flex h-full flex-col">
      <CardHeader className="pb-2">
        <div className="flex min-w-0 items-center gap-2">
          <CardTitle className="truncate">Totais dos cartões</CardTitle>
          {data.active_cards_count > 0 && (
            <Badge variant="secondary" className="shrink-0 text-[11px]">
              {data.active_cards_count}{' '}
              {data.active_cards_count === 1 ? 'ativo' : 'ativos'}
            </Badge>
          )}
        </div>

        <button
          type="button"
          onClick={() => navigate('/cards')}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-violet-700 transition-colors hover:bg-violet-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-violet-300 dark:hover:bg-violet-400/15 cursor-pointer"
        >
          <span>Ver cartões</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col justify-between gap-3.5 pt-1">
        {data.active_cards_count === 0 ? (
          <EmptyState
            compact
            domain="cards"
            icon={<CreditCard className="h-5 w-5" />}
            title="Nenhum cartão ativo"
            description="Cadastre um cartão de crédito para acompanhar limites, utilização e faturas do mês."
            actionLabel="Cadastrar cartão"
            onAction={() => navigate('/cards?new=1')}
          />
        ) : (
          <>
            {/* Bloco consolidado de limites e barra de utilização */}
            <SubCard className="space-y-3 p-3.5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div
                  className="min-w-0"
                  title={formatMoneyMasked(data.total_limit_cents, privacyMode)}
                >
                  <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                    Limite total
                  </p>
                  <MoneyValue
                    cents={data.total_limit_cents}
                    size="sm"
                    tone="default"
                    className="mt-0.5 max-w-full truncate"
                  />
                </div>

                <div
                  className="min-w-0"
                  title={formatMoneyMasked(data.used_limit_cents, privacyMode)}
                >
                  <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                    Em uso
                  </p>
                  <MoneyValue
                    cents={data.used_limit_cents}
                    size="sm"
                    tone={data.used_limit_cents > 0 ? 'expense' : 'default'}
                    className="mt-0.5 max-w-full truncate"
                  />
                </div>

                <div
                  className="min-w-0"
                  title={formatMoneyMasked(
                    data.available_limit_cents,
                    privacyMode,
                  )}
                >
                  <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                    Disponível
                  </p>
                  <MoneyValue
                    cents={data.available_limit_cents}
                    size="sm"
                    tone={data.available_limit_cents < 0 ? 'expense' : 'income'}
                    className="mt-0.5 max-w-full truncate"
                  />
                </div>

                <div
                  className="min-w-0"
                  title={formatMoneyMasked(
                    data.current_month_invoices_cents,
                    privacyMode,
                  )}
                >
                  <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                    Faturas do mês
                  </p>
                  <MoneyValue
                    cents={data.current_month_invoices_cents}
                    size="sm"
                    tone="balance"
                    className="mt-0.5 max-w-full truncate"
                  />
                  {data.unpaid_invoices_cents > 0 && (
                    <p
                      className="mt-0.5 flex items-baseline gap-1 truncate text-[10px] text-[var(--text-secondary)]"
                      title={`A pagar: ${formatMoneyMasked(data.unpaid_invoices_cents, privacyMode)}`}
                    >
                      <span>A pagar:</span>
                      <MoneyValue
                        cents={data.unpaid_invoices_cents}
                        size="xs"
                        tone="muted"
                        className="text-[10px]"
                      />
                    </p>
                  )}
                </div>
              </div>

              {/* Barra de utilização pill-shaped */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>Utilização do limite</span>
                  <span className="font-medium tabular-nums">
                    {displayPercent}
                  </span>
                </div>
                <div
                  className="relative h-5 w-full select-none"
                  title={
                    hidePercent
                      ? 'Utilização oculta no modo privado'
                      : `Utilização do limite: ${formatPercentBR(rawUtilization)}`
                  }
                >
                  <div
                    className={cn(
                      'absolute inset-0 overflow-hidden rounded-full',
                      barStyles.track,
                    )}
                  >
                    {clampedUtilization > 0 && (
                      <div
                        className={cn(
                          'h-full rounded-full transition-all duration-300',
                          barStyles.fill,
                        )}
                        style={{
                          width: `${clampedUtilization}%`,
                          minWidth: data.used_limit_cents > 0 ? '10px' : undefined,
                        }}
                      />
                    )}
                  </div>
                  <div className="pointer-events-none relative z-10 flex h-full items-center justify-end px-2">
                    <span
                      className={cn(
                        'text-[10px] leading-none font-semibold tabular-nums',
                        isInOverlapZone
                          ? 'rounded-full bg-white/85 px-1.5 py-0.5 text-slate-900 shadow-2xs dark:bg-slate-900/85 dark:text-slate-100'
                          : isCoveredByFill
                            ? barStyles.labelOnFill
                            : barStyles.labelOnTrack,
                      )}
                    >
                      {displayPercent}
                    </span>
                  </div>
                </div>
              </div>
            </SubCard>

            {/* Mini-lista clicável de cartões ativos */}
            {visibleCards.length > 0 && (
              <div className="divide-y divide-[var(--border-hairline)]">
                {visibleCards.map((card) => {
                  const statusMeta =
                    INVOICE_STATUS_META[card.invoice_status] ??
                    INVOICE_STATUS_META.none;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => navigate('/cards')}
                      className="group flex w-full items-center justify-between gap-3 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-slate-800/50 cursor-pointer"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="h-7 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: card.color || '#7C3AED' }}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-medium text-slate-800 group-hover:text-violet-700 dark:text-slate-100 dark:group-hover:text-violet-300">
                              {card.name}
                            </span>
                            <Badge
                              variant={statusMeta.variant}
                              className="shrink-0 px-2 py-0 text-[10px]"
                            >
                              {statusMeta.label}
                            </Badge>
                          </div>
                          {card.institution && (
                            <p className="truncate text-[11px] text-[var(--text-secondary)]">
                              {card.institution}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <div
                          title={`Fatura: ${formatMoneyMasked(card.invoice_total_cents, privacyMode)}`}
                        >
                          <MoneyValue
                            cents={card.invoice_total_cents}
                            size="sm"
                            tone="default"
                          />
                        </div>
                        <p
                          className="mt-0.5 flex items-baseline justify-end gap-1 text-[11px] text-[var(--text-secondary)]"
                          title={`Limite disponível: ${formatMoneyMasked(card.available_limit_cents, privacyMode)}`}
                        >
                          <span>Disp.</span>
                          <MoneyValue
                            cents={card.available_limit_cents}
                            size="xs"
                            tone={
                              card.available_limit_cents < 0
                                ? 'expense'
                                : 'muted'
                            }
                            className="text-[11px]"
                          />
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {remainingCardsCount > 0 && (
              <div className="pt-0.5 text-center">
                <button
                  type="button"
                  onClick={() => navigate('/cards')}
                  className="text-xs font-medium text-violet-700 hover:underline dark:text-violet-300 cursor-pointer"
                >
                  Ver todos os {data.active_cards_count} cartões
                </button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
