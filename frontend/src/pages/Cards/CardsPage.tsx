import * as React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  CheckCircle2,
  CreditCard,
  DollarSign,
  List,
  MinusCircle,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';

import { EmptyState } from '@/components/shared/EmptyState';
import { formatMoneyMasked, MoneyValue } from '@/components/shared/MoneyValue';
import { PageHeaderAccent } from '@/components/shared/PageHeaderAccent';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, SubCard } from '@/components/ui/card';
import { Label, Switch } from '@/components/ui/form-controls';
import {
  useArchiveCard,
  useCards,
  useReopenInvoice,
} from '@/hooks/useCards';
import { MONTH_NAMES_PT } from '@/lib/currency';
import { getDomainTheme } from '@/lib/domainTheme';
import { cn } from '@/lib/utils';
import {
  CARD_BRAND_LABELS,
  CardBrandBadge,
  CardFormDialog,
  CardInstitutionAvatar,
} from '@/pages/Cards/CardFormDialog';
import {
  InvoiceDetailDrawer,
  InvoiceStatusPill,
} from '@/pages/Cards/InvoiceDetailDrawer';
import {
  InvoicePaymentDialog,
  type InvoicePaymentTarget,
} from '@/pages/Cards/InvoicePaymentDialog';
import { useAppState } from '@/stores/appStore';
import type { CardOverviewOut, InvoiceSummaryOut } from '@/types/cards';
import { ApiError } from '@/types/common';

function formatIsoToDDMM(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}`;
}

function getInvoiceTitle(status: InvoiceSummaryOut['status']): string {
  if (status === 'paid') return 'Fatura paga';
  if (status === 'closed') return 'Fatura';
  return 'Fatura parcial';
}

interface CardsPageProps {
  onNewCardExpense?: (card: CardOverviewOut) => void;
}

export function CardsPage({ onNewCardExpense }: CardsPageProps = {}) {
  const location = useLocation();
  const navigate = useNavigate();
  const { year, month, searchQuery, setSearchQuery, privacyMode } =
    useAppState();
  const theme = getDomainTheme('cards');

  const [showArchived, setShowArchived] = React.useState(false);
  const [formOpen, setFormOpen] = React.useState(false);
  const [editingCard, setEditingCard] = React.useState<CardOverviewOut | null>(
    null,
  );
  const [drawerCardId, setDrawerCardId] = React.useState<number | null>(null);
  const [paymentTarget, setPaymentTarget] =
    React.useState<InvoicePaymentTarget | null>(null);
  const [confirmReopenCardId, setConfirmReopenCardId] = React.useState<
    number | null
  >(null);
  const [detailsOpen, setDetailsOpen] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const params = new URLSearchParams(location.search);
    const state = location.state as { openCreate?: boolean } | null;
    if (params.get('new') === '1' || state?.openCreate) {
      setEditingCard(null);
      setFormOpen(true);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.pathname, location.search, location.state, navigate]);

  const { data, isLoading, isError, error, refetch } = useCards({
    year,
    month,
    include_archived: showArchived,
  });

  const archiveMutation = useArchiveCard();
  const reopenMutation = useReopenInvoice();

  const allItems = data?.items ?? [];
  const trimmedSearch = searchQuery.trim().toLowerCase();

  const items = React.useMemo(() => {
    if (!trimmedSearch) return allItems;
    return allItems.filter((card) => {
      const brandLabel = CARD_BRAND_LABELS[card.brand].toLowerCase();
      return (
        card.name.toLowerCase().includes(trimmedSearch) ||
        brandLabel.includes(trimmedSearch) ||
        (card.institution ?? '').toLowerCase().includes(trimmedSearch) ||
        card.default_payment_account_name.toLowerCase().includes(trimmedSearch)
      );
    });
  }, [allItems, trimmedSearch]);

  const totals = data?.totals ?? {
    total_available_limit_cents: 0,
    total_month_expenses_cents: 0,
    total_invoices_cents: 0,
  };

  const detailStats = React.useMemo(() => {
    const activeCards = allItems.filter((c) => !c.is_archived);
    return activeCards.reduce(
      (acc, card) => ({
        creditLimitCents: acc.creditLimitCents + card.credit_limit_cents,
        openAmountCents: acc.openAmountCents + card.open_amount_cents,
        paidMonthCents: acc.paidMonthCents + card.invoice.paid_cents,
        remainingMonthCents:
          acc.remainingMonthCents + card.invoice.remaining_cents,
      }),
      {
        creditLimitCents: 0,
        openAmountCents: 0,
        paidMonthCents: 0,
        remainingMonthCents: 0,
      },
    );
  }, [allItems]);

  const selectedDrawerCard = React.useMemo(
    () => allItems.find((c) => c.id === drawerCardId) ?? null,
    [allItems, drawerCardId],
  );

  const handleCreateCard = () => {
    setActionError(null);
    setEditingCard(null);
    setFormOpen(true);
  };

  const handleEditCard = (card: CardOverviewOut) => {
    setActionError(null);
    setEditingCard(card);
    setFormOpen(true);
  };

  const handleNewExpense = (card: CardOverviewOut) => {
    if (onNewCardExpense) {
      onNewCardExpense(card);
      return;
    }
    navigate(`/transactions?new=1&card_id=${card.id}`);
  };

  const handleToggleArchive = async (card: CardOverviewOut) => {
    setActionError(null);
    try {
      await archiveMutation.mutateAsync(card.id);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível alterar o status do cartão.',
      );
    }
  };

  const handleConfirmReopen = async (card: CardOverviewOut) => {
    if (card.invoice.id === null) return;
    setActionError(null);
    try {
      await reopenMutation.mutateAsync(card.invoice.id);
      setConfirmReopenCardId(null);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível reabrir a fatura.',
      );
    }
  };

  const openPaymentForCard = (
    card: CardOverviewOut,
    summary: InvoiceSummaryOut = card.invoice,
  ) => {
    setActionError(null);
    setPaymentTarget({
      cardName: card.name,
      cardColor: card.color,
      defaultPaymentAccountId: card.default_payment_account_id,
      invoice: summary,
    });
  };

  const monthLabel = `${MONTH_NAMES_PT[month - 1] ?? ''} de ${year}`;

  return (
    <div className="flex min-h-full flex-col gap-5 pb-4">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-stretch gap-3">
          <PageHeaderAccent domain="cards" />
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Cartões de Crédito
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Faturas e limites — {monthLabel}
              {data
                ? ` · ${items.length} ${items.length === 1 ? 'cartão' : 'cartões'}`
                : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {trimmedSearch && (
            <Badge variant="secondary" className="gap-1.5 py-1 pr-1.5">
              <span>Busca: &ldquo;{searchQuery.trim()}&rdquo;</span>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="rounded-full p-0.5 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                aria-label="Limpar busca"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}

          <div className="flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3 py-1.5">
            <Switch
              id="toggle-archived-cards"
              checked={showArchived}
              onCheckedChange={setShowArchived}
            />
            <Label
              htmlFor="toggle-archived-cards"
              className="cursor-pointer select-none text-xs text-slate-600 dark:text-slate-300"
            >
              Mostrar arquivados
            </Label>
          </div>

          <Button onClick={handleCreateCard} className={theme.cta}>
            <Plus className="h-4 w-4" />
            Novo cartão
          </Button>
        </div>
      </div>

      {actionError && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="rounded p-1 hover:bg-red-100 dark:hover:bg-red-900/50 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Grid de cartões (desktop2.png) */}
      <div className="flex-1">
        {isError ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-6 py-16 text-center shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <AlertCircle className="h-8 w-8 text-red-500" />
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Erro ao carregar cartões de crédito
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {error instanceof Error
                  ? error.message
                  : 'Verifique a conexão com o servidor local.'}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              Tentar novamente
            </Button>
          </div>
        ) : isLoading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={idx}
                className="animate-pulse rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-xl bg-slate-200 dark:bg-slate-800" />
                    <div className="space-y-1.5">
                      <div className="h-4 w-28 rounded bg-slate-200 dark:bg-slate-800" />
                      <div className="h-3 w-20 rounded bg-slate-100 dark:bg-slate-800/70" />
                    </div>
                  </div>
                  <div className="h-6 w-20 rounded bg-slate-100 dark:bg-slate-800/70" />
                </div>
                <div className="mt-5 grid grid-cols-3 gap-2">
                  <div className="h-8 rounded bg-slate-100 dark:bg-slate-800/70" />
                  <div className="h-8 rounded bg-slate-100 dark:bg-slate-800/70" />
                  <div className="h-8 rounded bg-slate-100 dark:bg-slate-800/70" />
                </div>
                <div className="mt-3 h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800" />
                <div className="mt-5 grid grid-cols-3 gap-2">
                  <div className="h-8 rounded bg-slate-100 dark:bg-slate-800/70" />
                  <div className="h-8 rounded bg-slate-100 dark:bg-slate-800/70" />
                  <div className="h-8 rounded bg-slate-100 dark:bg-slate-800/70" />
                </div>
                <div className="mt-5 h-7 rounded bg-slate-100 dark:bg-slate-800/70" />
                <div className="mt-4 flex items-center justify-between">
                  <div className="h-6 w-16 rounded-full bg-slate-200 dark:bg-slate-800" />
                  <div className="h-6 w-28 rounded bg-slate-100 dark:bg-slate-800/70" />
                </div>
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <Card>
            <EmptyState
              domain="cards"
              icon={<CreditCard className="h-6 w-6" />}
              title={
                trimmedSearch
                  ? 'Nenhum cartão encontrado para a busca'
                  : 'Nenhum cartão de crédito cadastrado'
              }
              description={
                trimmedSearch
                  ? 'Tente outro termo ou limpe o filtro de pesquisa.'
                  : 'Cadastre seus cartões para acompanhar faturas mensais, parcelas, limite disponível e pagamentos.'
              }
              actionLabel={trimmedSearch ? 'Limpar busca' : '+ Novo cartão'}
              onAction={
                trimmedSearch ? () => setSearchQuery('') : handleCreateCard
              }
            />
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {items.map((card) => {
              const { invoice } = card;
              const isExceeded = card.available_limit_cents < 0;
              const limitDenom =
                card.credit_limit_cents > 0 ? card.credit_limit_cents : 1;

              let seg1Pct = 0;
              let seg2Pct = 0;

              if (isExceeded) {
                const openTotal = Math.max(
                  1,
                  card.current_invoice_open_cents +
                    card.other_invoices_open_cents,
                );
                seg1Pct = Math.min(
                  100,
                  (Math.max(0, card.current_invoice_open_cents) / openTotal) *
                    100,
                );
                seg2Pct = Math.max(0, 100 - seg1Pct);
              } else {
                seg1Pct = Math.min(
                  100,
                  Math.max(
                    0,
                    (card.current_invoice_open_cents / limitDenom) * 100,
                  ),
                );
                seg2Pct = Math.min(
                  100 - seg1Pct,
                  Math.max(
                    0,
                    (card.other_invoices_open_cents / limitDenom) * 100,
                  ),
                );
              }

              const isConfirmingReopen = confirmReopenCardId === card.id;
              const hasPayableBalance =
                invoice.id !== null && invoice.remaining_cents > 0;
              const invoiceDisplayAmount =
                invoice.status === 'paid' || invoice.status === 'closed'
                  ? invoice.net_due_cents
                  : invoice.remaining_cents;

              return (
                <article
                  key={card.id}
                  className={cn(
                    'flex flex-col rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-card)] p-5 shadow-none transition-colors hover:border-slate-300 dark:hover:border-slate-700',
                    card.is_archived && 'opacity-65',
                  )}
                >
                  {/* Topo do card */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <CardInstitutionAvatar
                        name={card.name}
                        institution={card.institution}
                        color={card.color}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h2 className="truncate text-[15px] font-semibold text-slate-900 dark:text-slate-100">
                            {card.name}
                          </h2>
                          {card.is_archived && (
                            <Badge
                              variant="secondary"
                              className="shrink-0 text-[10px]"
                            >
                              Arquivado
                            </Badge>
                          )}
                        </div>
                        <CardBrandBadge brand={card.brand} />
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5">
                      {card.is_default && (
                        <span
                          className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-emerald-500/20"
                          title="Cartão padrão"
                          aria-label="Cartão padrão"
                        />
                      )}

                      {!card.is_archived && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => handleNewExpense(card)}
                          title="Nova despesa neste cartão"
                          aria-label={`Nova despesa no cartão ${card.name}`}
                          className="h-7 w-7 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                        >
                          <Plus className="h-4 w-4" />
                        </Button>
                      )}

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setDrawerCardId(card.id)}
                        title="Ver lançamentos e detalhes da fatura"
                        aria-label={`Ver fatura de ${card.name}`}
                        className="h-7 w-7 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                      >
                        <List className="h-4 w-4" />
                      </Button>

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => handleEditCard(card)}
                        title="Editar cartão"
                        aria-label={`Editar cartão ${card.name}`}
                        className="h-7 w-7 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => void handleToggleArchive(card)}
                        disabled={archiveMutation.isPending}
                        title={
                          card.is_archived
                            ? 'Restaurar cartão'
                            : 'Arquivar cartão'
                        }
                        aria-label={
                          card.is_archived
                            ? `Restaurar ${card.name}`
                            : `Arquivar ${card.name}`
                        }
                        className="h-7 w-7 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                      >
                        {card.is_archived ? (
                          <ArchiveRestore className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Archive className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    </div>
                  </div>

                  {/* Métricas de limite */}
                  <SubCard className="mt-4 p-3">
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <span className="block text-[11px] text-[var(--text-secondary)]">
                          Limite
                        </span>
                        <MoneyValue
                          cents={card.credit_limit_cents}
                          size="xs"
                          tone="default"
                          className="mt-0.5"
                        />
                      </div>

                      <div className="text-center">
                        <span className="block text-[11px] text-[var(--text-secondary)]">
                          Em aberto
                        </span>
                        <MoneyValue
                          cents={card.open_amount_cents}
                          size="xs"
                          tone="default"
                          className="mt-0.5"
                        />
                      </div>

                      <div className="text-right">
                        <span className="block text-[11px] text-[var(--text-secondary)]">
                          Limite disp.
                        </span>
                        <MoneyValue
                          cents={card.available_limit_cents}
                          size="xs"
                          tone={isExceeded ? 'expense' : 'default'}
                          className="mt-0.5"
                        />
                      </div>
                    </div>

                    {/* Barra de progresso dupla */}
                    <div
                      className={cn(
                        'mt-2.5 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-200/90 dark:bg-slate-800',
                        isExceeded &&
                          'ring-1 ring-red-500/40 bg-red-100 dark:bg-red-950/60',
                      )}
                      title={`Fatura atual em aberto: ${formatMoneyMasked(card.current_invoice_open_cents, privacyMode)} · Outras faturas: ${formatMoneyMasked(card.other_invoices_open_cents, privacyMode)}`}
                    >
                      {seg1Pct > 0 && (
                        <div
                          className="h-full transition-all duration-300"
                          style={{
                            width: `${seg1Pct}%`,
                            backgroundColor: isExceeded ? '#DC2626' : card.color,
                          }}
                        />
                      )}
                      {seg2Pct > 0 && (
                        <div
                          className="h-full transition-all duration-300"
                          style={{
                            width: `${seg2Pct}%`,
                            backgroundColor: isExceeded ? '#EF4444' : card.color,
                            opacity: isExceeded ? 0.65 : 0.55,
                          }}
                        />
                      )}
                    </div>
                  </SubCard>

                  {/* Metadados: Conta, Fechamento, Vencimento */}
                  <div className="mt-4 grid grid-cols-3 gap-2">
                    <div className="min-w-0">
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                        Conta
                      </span>
                      <span
                        className="mt-0.5 block truncate text-xs font-semibold text-slate-800 dark:text-slate-200"
                        title={card.default_payment_account_name}
                      >
                        {card.default_payment_account_name}
                      </span>
                    </div>

                    <div className="text-center">
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                        Fechamento
                      </span>
                      <span className="mt-0.5 block text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                        {formatIsoToDDMM(invoice.closing_date)}
                      </span>
                    </div>

                    <div className="text-right">
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                        Vencimento
                      </span>
                      <span className="mt-0.5 block text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                        {formatIsoToDDMM(invoice.due_date)}
                      </span>
                    </div>
                  </div>

                  {/* Bloco da fatura do mês */}
                  <div className="mt-5 flex items-baseline justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setDrawerCardId(card.id)}
                      className="text-left text-sm font-medium text-slate-700 hover:text-blue-600 dark:text-slate-300 dark:hover:text-blue-400 cursor-pointer"
                    >
                      {getInvoiceTitle(invoice.status)}
                    </button>

                    <div className="text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {invoice.status === 'paid' && (
                          <CheckCircle2
                            className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                            aria-hidden="true"
                          />
                        )}
                        <MoneyValue
                          cents={invoiceDisplayAmount}
                          size="md"
                          tone={invoice.status === 'closed' ? 'expense' : 'default'}
                        />
                      </div>

                      {invoice.status === 'partially_paid' && (
                        <p className="text-[11px] text-amber-600 dark:text-amber-400">
                          Pago{' '}
                          <MoneyValue
                            cents={invoice.paid_cents}
                            size="xs"
                            tone="inherit"
                            className="text-[11px]"
                          />{' '}
                          de{' '}
                          <MoneyValue
                            cents={invoice.net_due_cents}
                            size="xs"
                            tone="inherit"
                            className="text-[11px]"
                          />
                        </p>
                      )}
                    </div>
                  </div>

                  {invoice.carryover_credit_cents > 0 && (
                    <div className="mt-2">
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                        <Sparkles className="h-3 w-3" />
                        <span>Crédito anterior abatido:</span>
                        <MoneyValue
                          cents={invoice.carryover_credit_cents}
                          size="xs"
                          tone="inherit"
                          className="text-[11px]"
                        />
                      </span>
                    </div>
                  )}

                  {/* Rodapé do card */}
                  <div className="mt-auto pt-4">
                    {isConfirmingReopen ? (
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-1.5 text-xs dark:border-amber-900/60 dark:bg-amber-950/40">
                        <span className="font-medium text-amber-800 dark:text-amber-300">
                          Reabrir e estornar?
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setConfirmReopenCardId(null)}
                            disabled={reopenMutation.isPending}
                            className="rounded-md px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-white/80 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Não
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleConfirmReopen(card)}
                            disabled={reopenMutation.isPending}
                            className="rounded-md bg-red-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                          >
                            {reopenMutation.isPending ? '...' : 'Sim'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <InvoiceStatusPill status={invoice.status} />

                        <div className="flex items-center gap-3">
                          {invoice.status === 'paid' && (
                            <button
                              type="button"
                              onClick={() => setConfirmReopenCardId(card.id)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              Reabrir fatura
                            </button>
                          )}

                          {invoice.status === 'partially_paid' && (
                            <>
                              <button
                                type="button"
                                onClick={() => openPaymentForCard(card)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Registrar pagamento
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmReopenCardId(card.id)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 hover:underline dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                Reabrir fatura
                              </button>
                            </>
                          )}

                          {(invoice.status === 'open' ||
                            invoice.status === 'closed') &&
                            (hasPayableBalance ? (
                              <button
                                type="button"
                                onClick={() => openPaymentForCard(card)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Registrar pagamento
                              </button>
                            ) : (
                              <span className="text-xs text-slate-400 dark:text-slate-500">
                                Sem lançamentos
                              </span>
                            ))}
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Barra flutuante fixa no rodapé */}
      <div className="pointer-events-none sticky bottom-0 z-20 mt-auto flex justify-center pt-2">
        <div className="pointer-events-auto relative flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-card)]/95 px-5 py-3 shadow-lg backdrop-blur-md">
          {detailsOpen && (
            <div className="absolute right-0 bottom-full mb-2 w-76 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] p-3.5 text-xs shadow-xl">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  Resumo consolidado ({monthLabel})
                </span>
                <button
                  type="button"
                  onClick={() => setDetailsOpen(false)}
                  className="text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label="Fechar detalhes"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <SubCard className="space-y-1.5 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">
                    Limite total somado
                  </span>
                  <MoneyValue
                    cents={detailStats.creditLimitCents}
                    size="xs"
                    tone="default"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">
                    Total em aberto (todas faturas)
                  </span>
                  <MoneyValue
                    cents={detailStats.openAmountCents}
                    size="xs"
                    tone="default"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">
                    Limite disponível consolidado
                  </span>
                  <MoneyValue
                    cents={totals.total_available_limit_cents}
                    size="xs"
                    tone={
                      totals.total_available_limit_cents < 0
                        ? 'expense'
                        : 'income'
                    }
                  />
                </div>
                <div className="flex items-center justify-between border-t border-[var(--border-hairline)] pt-1.5">
                  <span className="text-[var(--text-secondary)]">
                    Já pago nas faturas do mês
                  </span>
                  <MoneyValue
                    cents={detailStats.paidMonthCents}
                    size="xs"
                    tone="income"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">
                    Restante a pagar no mês
                  </span>
                  <MoneyValue
                    cents={detailStats.remainingMonthCents}
                    size="xs"
                    tone="default"
                  />
                </div>
              </SubCard>
            </div>
          )}

          <div className="flex items-center gap-1.5 text-xs">
            <CreditCard className="h-4 w-4 text-emerald-500" />
            <span className="text-[var(--text-secondary)]">
              Limite disp.:
            </span>
            <MoneyValue
              cents={totals.total_available_limit_cents}
              size="xs"
              tone={
                totals.total_available_limit_cents < 0 ? 'expense' : 'default'
              }
            />
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <MinusCircle className="h-4 w-4 text-red-500" />
            <span className="text-[var(--text-secondary)]">
              Despesas no mês:
            </span>
            <MoneyValue
              cents={totals.total_month_expenses_cents}
              size="xs"
              tone="default"
            />
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <span
              className={cn(
                'flex h-4 w-4 items-center justify-center rounded-full',
                theme.badge,
              )}
            >
              <DollarSign className="h-3 w-3" />
            </span>
            <span className="text-[var(--text-secondary)]">
              Total faturas:
            </span>
            <MoneyValue
              cents={totals.total_invoices_cents}
              size="xs"
              tone="default"
            />
          </div>

          <button
            type="button"
            onClick={() => setDetailsOpen((prev) => !prev)}
            className={cn(
              'ml-1 text-xs font-medium hover:underline cursor-pointer',
              theme.text,
            )}
          >
            Detalhes
          </button>
        </div>
      </div>

      {/* Modais e Drawer */}
      <CardFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        card={editingCard}
      />

      <InvoiceDetailDrawer
        open={selectedDrawerCard !== null}
        onOpenChange={(open) => {
          if (!open) setDrawerCardId(null);
        }}
        card={selectedDrawerCard}
        year={year}
        month={month}
        suspendEscape={paymentTarget !== null}
        onRequestPayment={(summary) => {
          if (selectedDrawerCard) {
            openPaymentForCard(selectedDrawerCard, summary);
          }
        }}
        onNewCardExpense={handleNewExpense}
      />

      <InvoicePaymentDialog
        open={paymentTarget !== null}
        onOpenChange={(open) => {
          if (!open) setPaymentTarget(null);
        }}
        target={paymentTarget}
      />
    </div>
  );
}
