import * as React from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Landmark,
  Lock,
  LockOpen,
  Plus,
  ReceiptText,
  RotateCcw,
  X,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  useCloseInvoice,
  useInvoiceDetail,
  useReopenInvoice,
} from '@/hooks/useCards';
import { formatCentsToBRL, MONTH_NAMES_PT } from '@/lib/currency';
import { cn } from '@/lib/utils';
import { CardInstitutionAvatar } from '@/pages/Cards/CardFormDialog';
import type {
  CardOverviewOut,
  InvoiceStatus,
  InvoiceSummaryOut,
} from '@/types/cards';
import { ApiError } from '@/types/common';

function formatIsoDateBR(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function InvoiceStatusPill({ status }: { status: InvoiceStatus }) {
  switch (status) {
    case 'paid':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-2xs">
          <Check className="h-3 w-3 stroke-[2.75]" />
          Paga
        </span>
      );
    case 'open':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-2xs">
          <LockOpen className="h-3 w-3" />
          Aberta
        </span>
      );
    case 'closed':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-2xs">
          <Lock className="h-3 w-3" />
          Fechada
        </span>
      );
    case 'partially_paid':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-2xs">
          <Clock className="h-3 w-3" />
          Parcial
        </span>
      );
  }
}

interface InvoiceDetailDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  card: CardOverviewOut | null;
  year: number;
  month: number;
  suspendEscape?: boolean;
  onRequestPayment: (summary: InvoiceSummaryOut) => void;
  onNewCardExpense?: (card: CardOverviewOut) => void;
}

export function InvoiceDetailDrawer({
  open,
  onOpenChange,
  card,
  year,
  month,
  suspendEscape = false,
  onRequestPayment,
  onNewCardExpense,
}: InvoiceDetailDrawerProps) {
  const { data, isLoading, isError, error, refetch } = useInvoiceDetail(
    open && card ? card.id : null,
    year,
    month,
  );

  const closeInvoiceMutation = useCloseInvoice();
  const reopenInvoiceMutation = useReopenInvoice();

  const [confirmReopen, setConfirmReopen] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setConfirmReopen(false);
    setActionError(null);
  }, [open, card?.id, year, month]);

  React.useEffect(() => {
    if (!open || suspendEscape) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, suspendEscape, onOpenChange]);

  if (!open || !card) return null;

  const summary = data?.summary ?? card.invoice;
  const transactions = data?.transactions ?? [];
  const payments = data?.payments ?? [];
  const monthLabel = `${MONTH_NAMES_PT[month - 1] ?? ''} de ${year}`;

  const canClose =
    summary.id !== null &&
    summary.status === 'open' &&
    summary.remaining_cents > 0;
  const canPay =
    summary.id !== null &&
    summary.remaining_cents > 0 &&
    summary.status !== 'paid';
  const canReopen =
    summary.id !== null &&
    (summary.status === 'paid' ||
      summary.status === 'closed' ||
      summary.status === 'partially_paid');

  const handleCloseInvoice = async () => {
    if (summary.id === null) return;
    setActionError(null);
    try {
      await closeInvoiceMutation.mutateAsync(summary.id);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível fechar a fatura.',
      );
    }
  };

  const handleReopenInvoice = async () => {
    if (summary.id === null) return;
    setActionError(null);
    try {
      await reopenInvoiceMutation.mutateAsync(summary.id);
      setConfirmReopen(false);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível reabrir a fatura.',
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[1px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onOpenChange(false);
        }
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="invoice-drawer-title"
        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-3">
            <CardInstitutionAvatar
              name={card.name}
              institution={card.institution}
              color={card.color}
              className="h-10 w-10"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="invoice-drawer-title"
                  className="truncate text-base font-semibold text-slate-900 dark:text-slate-100"
                >
                  {card.name}
                </h2>
                <InvoiceStatusPill status={summary.status} />
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Fatura de {monthLabel} · Fechamento{' '}
                {formatIsoDateBR(summary.closing_date)} · Vencimento{' '}
                {formatIsoDateBR(summary.due_date)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
            aria-label="Fechar detalhes da fatura"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {actionError && (
            <div className="flex items-start justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{actionError}</span>
              </div>
              <button
                type="button"
                onClick={() => setActionError(null)}
                className="rounded p-0.5 hover:bg-red-100 dark:hover:bg-red-900/50 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Resumo numérico */}
          <section>
            <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Resumo da fatura
            </h3>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Compras brutas
                </span>
                <span className="mt-1 block text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatCentsToBRL(summary.gross_cents)}
                </span>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Estornos / Créditos
                </span>
                <span
                  className={cn(
                    'mt-1 block text-sm font-semibold tabular-nums',
                    summary.refunds_cents > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400',
                  )}
                >
                  {summary.refunds_cents > 0 ? '-' : ''}
                  {formatCentsToBRL(summary.refunds_cents)}
                </span>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Crédito anterior
                </span>
                <span
                  className={cn(
                    'mt-1 block text-sm font-semibold tabular-nums',
                    summary.carryover_credit_cents > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400',
                  )}
                >
                  {summary.carryover_credit_cents > 0 ? '-' : ''}
                  {formatCentsToBRL(summary.carryover_credit_cents)}
                </span>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Total líquido
                </span>
                <span className="mt-1 block text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatCentsToBRL(summary.net_due_cents)}
                </span>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Pago até agora
                </span>
                <span
                  className={cn(
                    'mt-1 block text-sm font-semibold tabular-nums',
                    summary.paid_cents > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400',
                  )}
                >
                  {formatCentsToBRL(summary.paid_cents)}
                </span>
              </div>

              <div
                className={cn(
                  'rounded-xl border p-3',
                  summary.remaining_cents > 0 && summary.status === 'closed'
                    ? 'border-red-200 bg-red-50/70 dark:border-red-900/50 dark:bg-red-950/30'
                    : summary.status === 'paid'
                      ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/50 dark:bg-emerald-950/30'
                      : 'border-slate-200/80 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40',
                )}
              >
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Restante
                </span>
                <span
                  className={cn(
                    'mt-1 block text-sm font-bold tabular-nums',
                    summary.remaining_cents > 0 && summary.status === 'closed'
                      ? 'text-red-600 dark:text-red-400'
                      : summary.status === 'paid'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-900 dark:text-slate-100',
                  )}
                >
                  {formatCentsToBRL(summary.remaining_cents)}
                </span>
              </div>
            </div>
          </section>

          {/* Conteúdo carregado da API */}
          {isLoading ? (
            <div className="space-y-3 animate-pulse">
              <div className="h-4 w-40 rounded bg-slate-200 dark:bg-slate-800" />
              {Array.from({ length: 4 }).map((_, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between rounded-xl border border-slate-100 p-3 dark:border-slate-800"
                >
                  <div className="space-y-1.5">
                    <div className="h-3.5 w-44 rounded bg-slate-200 dark:bg-slate-800" />
                    <div className="h-3 w-28 rounded bg-slate-100 dark:bg-slate-800/60" />
                  </div>
                  <div className="h-4 w-20 rounded bg-slate-200 dark:bg-slate-800" />
                </div>
              ))}
            </div>
          ) : isError ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-slate-200 px-4 py-10 text-center dark:border-slate-800">
              <AlertCircle className="h-7 w-7 text-red-500" />
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Erro ao carregar detalhes da fatura
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {error instanceof Error
                    ? error.message
                    : 'Não foi possível obter os lançamentos da fatura.'}
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={() => refetch()}>
                Tentar novamente
              </Button>
            </div>
          ) : (
            <>
              {/* Lançamentos da fatura */}
              <section>
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ReceiptText className="h-4 w-4 text-slate-400" />
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Lançamentos da fatura
                    </h3>
                    <Badge variant="secondary" className="text-[10px]">
                      {transactions.length}
                    </Badge>
                  </div>
                  {onNewCardExpense && !card.is_archived && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => onNewCardExpense(card)}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Nova compra
                    </Button>
                  )}
                </div>

                {transactions.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center dark:border-slate-800">
                    <CreditCard className="h-6 w-6 text-slate-300 dark:text-slate-600" />
                    <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      Nenhum lançamento nesta fatura
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Compras realizadas neste cartão aparecerão listadas aqui.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200/80 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                    {transactions.map((tx) => {
                      const isCredit = tx.type === 'income';
                      const categoryLabel = tx.parent_category_name
                        ? `${tx.parent_category_name} › ${tx.category_name ?? ''}`
                        : tx.category_name;

                      return (
                        <div
                          key={tx.id}
                          className="flex items-center justify-between gap-3 px-4 py-3 text-sm transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                                {tx.description}
                              </span>
                              {tx.installment_number !== null &&
                                tx.installment_total !== null && (
                                  <Badge
                                    variant="secondary"
                                    className="px-1.5 py-0 text-[10px] font-semibold tabular-nums"
                                  >
                                    {tx.installment_number}/{tx.installment_total}
                                  </Badge>
                                )}
                              {isCredit && (
                                <Badge
                                  variant="success"
                                  className="px-1.5 py-0 text-[10px]"
                                >
                                  Estorno
                                </Badge>
                              )}
                            </div>

                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                              <span className="tabular-nums">
                                {formatIsoDateBR(tx.date_transaction)}
                              </span>
                              {categoryLabel && (
                                <span className="inline-flex items-center gap-1.5 truncate">
                                  <span
                                    className="h-2 w-2 shrink-0 rounded-full"
                                    style={{
                                      backgroundColor:
                                        tx.category_color || '#64748B',
                                    }}
                                  />
                                  <span className="truncate">{categoryLabel}</span>
                                </span>
                              )}
                            </div>
                          </div>

                          <span
                            className={cn(
                              'shrink-0 font-semibold tabular-nums',
                              isCredit
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-900 dark:text-slate-100',
                            )}
                          >
                            {isCredit ? '-' : ''}
                            {formatCentsToBRL(tx.amount_cents)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Histórico de pagamentos */}
              <section>
                <div className="mb-2.5 flex items-center gap-2">
                  <Landmark className="h-4 w-4 text-slate-400" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Histórico de pagamentos
                  </h3>
                  <Badge variant="secondary" className="text-[10px]">
                    {payments.length}
                  </Badge>
                </div>

                {payments.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 px-4 py-5 text-center text-xs text-slate-400 dark:border-slate-800">
                    Nenhum pagamento registrado para esta fatura ainda.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200/80 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                    {payments.map((payment) => (
                      <div
                        key={payment.id}
                        className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                            <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                              {payment.account_name}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400">
                            <span className="tabular-nums">
                              {formatIsoDateBR(payment.payment_date)}
                            </span>
                            {payment.notes && (
                              <span className="truncate">· {payment.notes}</span>
                            )}
                          </div>
                        </div>
                        <span className="shrink-0 font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {formatCentsToBRL(payment.amount_cents)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>

        {/* Rodapé de ações */}
        <div className="border-t border-slate-100 bg-slate-50/70 px-6 py-4 dark:border-slate-800 dark:bg-slate-900/90">
          {confirmReopen ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-700 dark:text-slate-300">
                Reabrir fatura estorna os pagamentos vinculados e restaura o saldo nas contas. Confirmar?
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setConfirmReopen(false)}
                  disabled={reopenInvoiceMutation.isPending}
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() => void handleReopenInvoice()}
                  disabled={reopenInvoiceMutation.isPending}
                >
                  {reopenInvoiceMutation.isPending
                    ? 'Reabrindo...'
                    : 'Sim, reabrir fatura'}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {canClose && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleCloseInvoice()}
                    disabled={closeInvoiceMutation.isPending}
                  >
                    <Lock className="h-3.5 w-3.5" />
                    {closeInvoiceMutation.isPending
                      ? 'Fechando...'
                      : 'Fechar fatura'}
                  </Button>
                )}

                {canReopen && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setConfirmReopen(true)}
                    disabled={reopenInvoiceMutation.isPending}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reabrir fatura
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-2">
                {canPay ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => onRequestPayment(summary)}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Registrar pagamento
                  </Button>
                ) : (
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {summary.status === 'paid'
                      ? 'Fatura quitada'
                      : 'Sem saldo em aberto'}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
