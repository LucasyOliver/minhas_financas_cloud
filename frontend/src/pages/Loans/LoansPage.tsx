import * as React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  Calendar,
  CheckCircle2,
  ExternalLink,
  HandCoins,
  History,
  Landmark,
  Layers,
  ListChecks,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';

import { EmptyState } from '@/components/shared/EmptyState';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { PageHeaderAccent } from '@/components/shared/PageHeaderAccent';
import { useToast } from '@/components/shared/ToastProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, SubCard } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  useDeleteLoan,
  useLoans,
  useUpdateLoanStatus,
} from '@/hooks/useLoans';
import { formatPercentBR } from '@/lib/currency';
import { getDomainTheme } from '@/lib/domainTheme';
import { formatGoalDateBR } from '@/lib/goalUtils';
import { cn } from '@/lib/utils';
import { CategoryIcon } from '@/pages/Categories/CategoryFormDialog';
import { LoanFormDialog } from '@/pages/Loans/LoanFormDialog';
import { LoanHistoryDrawer } from '@/pages/Loans/LoanHistoryDrawer';
import {
  formatLoanCetSummary,
  getLoanTransactionsUrl,
} from '@/pages/Loans/loanMath';
import { LoanPaymentDialog } from '@/pages/Loans/LoanPaymentDialog';
import { useAppState } from '@/stores/appStore';
import { ApiError } from '@/types/common';
import type {
  LoanDirectionFilter,
  LoanOut,
  LoanStatus,
  LoanStatusFilter,
} from '@/types/loans';

type LoanTabKey = 'lent_open' | 'borrowed_open' | 'paid' | 'cancelled';

interface LoanTabConfig {
  key: LoanTabKey;
  label: string;
  direction: LoanDirectionFilter;
  status: LoanStatusFilter;
}

const LOAN_TABS: LoanTabConfig[] = [
  {
    key: 'lent_open',
    label: 'Emprestei (A receber)',
    direction: 'lent',
    status: 'open',
  },
  {
    key: 'borrowed_open',
    label: 'Tomei emprestado (A pagar)',
    direction: 'borrowed',
    status: 'open',
  },
  {
    key: 'paid',
    label: 'Quitados',
    direction: 'all',
    status: 'paid',
  },
  {
    key: 'cancelled',
    label: 'Cancelados',
    direction: 'all',
    status: 'cancelled',
  },
];

function LoansSkeleton() {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        {[0, 1, 2].map((idx) => (
          <SubCard key={idx} className="space-y-2.5 p-4">
            <div className="h-3 w-28 animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
            <div className="h-7 w-36 animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
          </SubCard>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((idx) => (
          <Card key={idx} className="space-y-4 p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-2">
                <div className="h-4 w-36 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-3 w-28 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
              </div>
              <div className="h-5 w-16 animate-pulse rounded-full bg-slate-200 dark:bg-slate-800" />
            </div>
            <div className="h-32 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/80" />
            <div className="h-5 w-full animate-pulse rounded-full bg-slate-200 dark:bg-slate-800" />
          </Card>
        ))}
      </div>
    </div>
  );
}

export function LoansPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { privacyMode, showPercentagesInPrivacy } = useAppState();
  const hidePercent = privacyMode && !showPercentagesInPrivacy;
  const { toast } = useToast();
  const loansTheme = getDomainTheme('loans');

  const [activeTab, setActiveTab] = React.useState<LoanTabKey>('lent_open');
  const [search, setSearch] = React.useState('');

  const [formOpen, setFormOpen] = React.useState(false);
  const [editingLoan, setEditingLoan] = React.useState<LoanOut | null>(null);

  const [paymentOpen, setPaymentOpen] = React.useState(false);
  const [paymentLoan, setPaymentLoan] = React.useState<LoanOut | null>(null);

  const [historyLoanId, setHistoryLoanId] = React.useState<number | null>(null);
  const [historyOpen, setHistoryOpen] = React.useState(false);

  const [deletingLoan, setDeletingLoan] = React.useState<LoanOut | null>(null);
  const [busyStatusLoanId, setBusyStatusLoanId] = React.useState<number | null>(
    null,
  );

  // Suporte a ?new=1 (Command Palette)
  React.useEffect(() => {
    const params = new URLSearchParams(location.search);
    const state = location.state as { openCreate?: boolean } | null;
    if (params.get('new') === '1' || state?.openCreate) {
      setEditingLoan(null);
      setFormOpen(true);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.pathname, location.search, location.state, navigate]);

  const currentTabConfig =
    LOAN_TABS.find((t) => t.key === activeTab) ?? LOAN_TABS[0];

  const trimmedSearch = search.trim();
  const { data, isLoading, isFetching, isError, error, refetch } = useLoans({
    direction: currentTabConfig.direction,
    status: currentTabConfig.status,
    search: trimmedSearch || undefined,
  });

  const updateStatusMutation = useUpdateLoanStatus();
  const deleteLoanMutation = useDeleteLoan();

  const items = data?.items ?? [];
  const summary = data?.summary ?? {
    open_lent_count: 0,
    open_borrowed_count: 0,
    paid_count: 0,
    cancelled_count: 0,
    total_receivable_cents: 0,
    total_payable_cents: 0,
    net_balance_cents: 0,
  };

  const getTabCount = (key: LoanTabKey): number => {
    switch (key) {
      case 'lent_open':
        return summary.open_lent_count;
      case 'borrowed_open':
        return summary.open_borrowed_count;
      case 'paid':
        return summary.paid_count;
      case 'cancelled':
        return summary.cancelled_count;
    }
  };

  const handleOpenCreate = () => {
    setEditingLoan(null);
    setFormOpen(true);
  };

  const handleOpenEdit = (loan: LoanOut) => {
    setEditingLoan(loan);
    setFormOpen(true);
  };

  const handleOpenPayment = (loan: LoanOut) => {
    setPaymentLoan(loan);
    setPaymentOpen(true);
  };

  const handleOpenHistory = (loan: LoanOut) => {
    setHistoryLoanId(loan.id);
    setHistoryOpen(true);
  };

  const handleStatusChange = async (loan: LoanOut, nextStatus: LoanStatus) => {
    setBusyStatusLoanId(loan.id);
    try {
      await updateStatusMutation.mutateAsync({
        id: loan.id,
        payload: { status: nextStatus },
      });
      const actionLabel =
        nextStatus === 'cancelled'
          ? loan.has_materialized_installments
            ? 'cancelado e parcelas pendentes removidas'
            : 'cancelado'
          : nextStatus === 'open'
            ? 'reaberto'
            : 'marcado como quitado';
      toast.success(
        'Status atualizado',
        `Empréstimo com "${loan.counterparty_name}" foi ${actionLabel}.`,
      );
    } catch (err) {
      toast.error(
        'Erro ao atualizar status',
        err instanceof ApiError
          ? err.message
          : 'Não foi possível alterar o status do empréstimo.',
      );
    } finally {
      setBusyStatusLoanId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingLoan) return;
    try {
      const targetName = deletingLoan.counterparty_name;
      const hadMaterialized = deletingLoan.has_materialized_installments;
      await deleteLoanMutation.mutateAsync(deletingLoan.id);
      if (historyLoanId === deletingLoan.id) {
        setHistoryOpen(false);
        setHistoryLoanId(null);
      }
      setDeletingLoan(null);
      toast.success(
        'Empréstimo excluído',
        hadMaterialized
          ? `Registro de "${targetName}" e suas parcelas vinculadas foram removidos.`
          : `Registro de "${targetName}" removido. Lançamentos bancários avulsos foram preservados.`,
      );
    } catch (err) {
      toast.error(
        'Erro ao excluir empréstimo',
        err instanceof ApiError
          ? err.message
          : 'Não foi possível excluir este empréstimo.',
      );
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-5">
      {/* Header da página */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <PageHeaderAccent domain="loans" />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                Empréstimos
              </h1>
              {isFetching && !isLoading && (
                <RefreshCw
                  className="h-3.5 w-3.5 animate-spin text-slate-400 dark:text-slate-500"
                  aria-label="Atualizando empréstimos"
                />
              )}
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Controle empréstimos a receber e a pagar com CET, parcelas
              integradas aos Lançamentos e quitação em 1 clique.
            </p>
          </div>
        </div>

        <Button
          type="button"
          onClick={handleOpenCreate}
          className={loansTheme.cta}
        >
          <Plus className="h-4 w-4" />
          Novo empréstimo
        </Button>
      </div>

      {/* Faixa superior de 3 KPIs */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        <SubCard className="flex flex-col justify-between gap-2 bg-[var(--surface-card)] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              Total a receber
            </span>
            <Badge variant="success" className="px-2 py-0.5 text-[10px]">
              {summary.open_lent_count} em aberto
            </Badge>
          </div>
          <MoneyValue
            cents={summary.total_receivable_cents}
            size="lg"
            tone="income"
          />
        </SubCard>

        <SubCard className="flex flex-col justify-between gap-2 bg-[var(--surface-card)] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              Total a pagar
            </span>
            <Badge variant="destructive" className="px-2 py-0.5 text-[10px]">
              {summary.open_borrowed_count} em aberto
            </Badge>
          </div>
          <MoneyValue
            cents={summary.total_payable_cents}
            size="lg"
            tone="expense"
          />
        </SubCard>

        <SubCard className="flex flex-col justify-between gap-2 bg-[var(--surface-card)] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              Saldo líquido
            </span>
            <span className="text-[11px] text-[var(--text-secondary)]">
              A receber − A pagar
            </span>
          </div>
          <MoneyValue
            cents={summary.net_balance_cents}
            size="lg"
            signed
            tone="auto"
          />
        </SubCard>
      </div>

      {/* Barra de controles: Abas + Busca */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Filtrar empréstimos"
          className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] p-1"
        >
          {LOAN_TABS.map((tab) => {
            const active = activeTab === tab.key;
            const count = getTabCount(tab.key);
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.key)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                  active
                    ? loansTheme.pillActive
                    : 'border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100',
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn(
                    'inline-flex min-w-[18px] items-center justify-center rounded-full px-1.5 py-0.2 text-[10px] font-semibold tabular-nums',
                    active
                      ? 'bg-cyan-600/15 text-cyan-800 dark:bg-cyan-400/20 dark:text-cyan-200'
                      : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <Input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar contraparte, descrição ou notas..."
            aria-label="Buscar empréstimos"
            className="h-9 pl-8 pr-8 text-xs"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Limpar busca"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Conteúdo principal */}
      {isLoading ? (
        <LoansSkeleton />
      ) : isError ? (
        <Card className="p-8">
          <div className="flex flex-col items-center justify-center gap-3 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400">
              <AlertCircle className="h-5 w-5" />
            </span>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Não foi possível carregar os empréstimos
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                {error instanceof ApiError
                  ? error.message
                  : 'Verifique a conexão e tente novamente.'}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => refetch()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Tentar novamente
            </Button>
          </div>
        </Card>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            domain="loans"
            icon={<HandCoins className="h-5 w-5" />}
            title={
              trimmedSearch
                ? 'Nenhum empréstimo encontrado'
                : activeTab === 'lent_open'
                  ? 'Nenhum empréstimo a receber em aberto'
                  : activeTab === 'borrowed_open'
                    ? 'Nenhum empréstimo a pagar em aberto'
                    : activeTab === 'paid'
                      ? 'Nenhum empréstimo quitado ainda'
                      : 'Nenhum empréstimo cancelado'
            }
            description={
              trimmedSearch
                ? `Não encontramos empréstimos correspondentes a "${trimmedSearch}".`
                : activeTab === 'lent_open'
                  ? 'Registre dinheiro emprestado para amigos, familiares ou terceiros e acompanhe cada parcela no extrato.'
                  : activeTab === 'borrowed_open'
                    ? 'Cadastre empréstimos tomados com CET e parcelas automáticas nos Lançamentos.'
                    : activeTab === 'paid'
                      ? 'Empréstimos totalmente quitados aparecerão automaticamente nesta aba.'
                      : 'Empréstimos cancelados ficam arquivados aqui caso precise consultá-los ou reabri-los.'
            }
            actionLabel={
              trimmedSearch
                ? 'Limpar busca'
                : activeTab === 'lent_open' || activeTab === 'borrowed_open'
                  ? '+ Novo empréstimo'
                  : undefined
            }
            onAction={
              trimmedSearch
                ? () => setSearch('')
                : activeTab === 'lent_open' || activeTab === 'borrowed_open'
                  ? handleOpenCreate
                  : undefined
            }
          />
        </Card>
      ) : (
        <div
          className={cn(
            'grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3 transition-opacity',
            isFetching && 'opacity-85',
          )}
        >
          {items.map((loan) => {
            const isLent = loan.direction === 'lent';
            const isBusyStatus = busyStatusLoanId === loan.id;
            const clampedProgress = Math.min(
              100,
              Math.max(0, loan.progress_percent),
            );
            const cetSummary = formatLoanCetSummary(loan, hidePercent);
            const nextInstallmentNumber = Math.min(
              loan.installments_count,
              loan.paid_installments_count + 1,
            );

            return (
              <Card
                key={loan.id}
                className="flex flex-col justify-between overflow-hidden transition-colors hover:border-slate-300 dark:hover:border-slate-700"
              >
                <div className="space-y-4 p-5">
                  {/* Cabeçalho */}
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h2
                        className="truncate text-[15px] font-semibold leading-snug text-slate-900 dark:text-slate-100"
                        title={loan.counterparty_name}
                      >
                        {loan.counterparty_name}
                      </h2>
                      <Badge
                        variant={isLent ? 'success' : 'destructive'}
                        className="shrink-0 gap-1 px-2 py-0.5 text-[10px]"
                      >
                        {isLent ? (
                          <ArrowUpRight className="h-2.5 w-2.5" />
                        ) : (
                          <ArrowDownLeft className="h-2.5 w-2.5" />
                        )}
                        {isLent ? 'A receber' : 'A pagar'}
                      </Badge>
                    </div>

                    {loan.description && (
                      <p
                        className="line-clamp-2 text-xs text-[var(--text-secondary)]"
                        title={loan.description}
                      >
                        {loan.description}
                      </p>
                    )}

                    {/* Badges de status, categoria especial, conta e progresso de parcelas */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {loan.is_overdue && (
                        <Badge
                          variant="destructive"
                          className="px-2 py-0.5 text-[10px] font-semibold"
                        >
                          Vencido
                        </Badge>
                      )}

                      {loan.status === 'paid' && (
                        <Badge
                          variant="success"
                          className="gap-1 px-2 py-0.5 text-[10px]"
                        >
                          <CheckCircle2 className="h-2.5 w-2.5" />
                          Quitado
                        </Badge>
                      )}

                      {loan.status === 'cancelled' && (
                        <Badge
                          variant="secondary"
                          className="px-2 py-0.5 text-[10px]"
                        >
                          Cancelado
                        </Badge>
                      )}

                      {loan.has_materialized_installments &&
                        loan.category_name && (
                          <Badge
                            variant="secondary"
                            className="gap-1 px-2 py-0.5 text-[10px] font-medium"
                          >
                            <CategoryIcon
                              name={loan.category_icon || '🤝'}
                              className="h-3 w-3"
                            />
                            <span className="max-w-[120px] truncate">
                              {loan.category_name}
                            </span>
                          </Badge>
                        )}

                      {loan.has_materialized_installments &&
                        loan.account_name && (
                          <Badge
                            variant="secondary"
                            className="gap-1 px-2 py-0.5 text-[10px] font-medium"
                          >
                            <Landmark className="h-2.5 w-2.5 text-cyan-700 dark:text-cyan-400" />
                            <span className="max-w-[120px] truncate">
                              {loan.account_name}
                            </span>
                          </Badge>
                        )}

                      {loan.installments_count > 1 &&
                        (loan.has_materialized_installments ? (
                          <Badge
                            variant="secondary"
                            className="gap-1 px-2 py-0.5 text-[10px] tabular-nums"
                          >
                            <Layers className="h-2.5 w-2.5" />
                            {loan.status === 'open' &&
                            loan.paid_installments_count <
                              loan.installments_count
                              ? `Parcela ${nextInstallmentNumber}/${loan.installments_count} · ${loan.paid_installments_count}/${loan.installments_count} ${isLent ? 'recebidas' : 'pagas'}`
                              : `${loan.paid_installments_count}/${loan.installments_count} ${isLent ? 'recebidas' : 'pagas'}`}
                          </Badge>
                        ) : (
                          <Badge
                            variant="secondary"
                            className="gap-1 px-2 py-0.5 text-[10px]"
                          >
                            <Layers className="h-2.5 w-2.5" />
                            {loan.installments_count}x parcelas
                          </Badge>
                        ))}
                    </div>
                  </div>

                  {/* Bloco de valores em SubCard */}
                  <SubCard className="space-y-2 p-3.5 text-xs">
                    {(loan.installments_count > 1 ||
                      loan.has_materialized_installments) && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[var(--text-secondary)]">
                          Valor da parcela
                        </span>
                        <MoneyValue cents={loan.installment_cents} size="sm" />
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--text-secondary)]">
                        Valor solicitado
                      </span>
                      <MoneyValue
                        cents={loan.principal_cents}
                        size="sm"
                        tone="muted"
                      />
                    </div>

                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[var(--text-secondary)]">
                        Total combinado
                      </span>
                      <div className="text-right">
                        <MoneyValue
                          cents={loan.total_expected_cents}
                          size="sm"
                        />
                        {cetSummary && (
                          <p className="mt-0.5 text-[10px] font-medium text-[var(--text-secondary)] tabular-nums">
                            {cetSummary}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--text-secondary)]">
                        {isLent ? 'Recebido' : 'Pago'}
                      </span>
                      <MoneyValue
                        cents={loan.paid_cents}
                        size="sm"
                        tone={isLent ? 'income' : 'default'}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        Restante
                      </span>
                      <MoneyValue
                        cents={loan.remaining_cents}
                        size="sm"
                        tone={
                          loan.remaining_cents === 0
                            ? 'muted'
                            : isLent
                              ? 'default'
                              : 'expense'
                        }
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2 text-[11px] text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3 w-3 shrink-0" />
                        Início: {formatGoalDateBR(loan.start_date)}
                      </span>
                      <span
                        className={cn(
                          loan.is_overdue &&
                            'font-semibold text-red-600 dark:text-red-400',
                        )}
                        title={
                          loan.due_date &&
                          loan.final_due_date &&
                          loan.due_date !== loan.final_due_date
                            ? `1ª parcela: ${formatGoalDateBR(loan.due_date)} · Último vencimento: ${formatGoalDateBR(loan.final_due_date)}`
                            : undefined
                        }
                      >
                        {loan.final_due_date &&
                        (loan.installments_count > 1 ||
                          loan.has_materialized_installments)
                          ? `Último venc.: ${formatGoalDateBR(loan.final_due_date)}`
                          : loan.due_date
                            ? `Venc.: ${formatGoalDateBR(loan.due_date)}`
                            : 'Sem vencimento'}
                      </span>
                    </div>
                  </SubCard>

                  {/* Barra de progresso pill-shaped (h-5 rounded-full) */}
                  <div className="flex items-center gap-2.5">
                    <div
                      className="h-5 flex-1 overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800"
                      role="progressbar"
                      aria-valuenow={
                        hidePercent ? undefined : Math.round(clampedProgress)
                      }
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={
                        hidePercent
                          ? `Progresso oculto de ${loan.counterparty_name}`
                          : `Progresso de ${loan.counterparty_name}: ${formatPercentBR(loan.progress_percent)}`
                      }
                    >
                      <div
                        className={cn(
                          'h-full rounded-full transition-[width] duration-500 ease-out',
                          isLent
                            ? 'bg-emerald-500 dark:bg-emerald-400'
                            : loan.is_overdue
                              ? 'bg-red-500 dark:bg-red-400'
                              : 'bg-blue-600 dark:bg-blue-400',
                        )}
                        style={{ width: `${clampedProgress}%` }}
                      />
                    </div>
                    <span className="min-w-[42px] shrink-0 text-right text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                      {hidePercent
                        ? '••%'
                        : formatPercentBR(loan.progress_percent)}
                    </span>
                  </div>
                </div>

                {/* Rodapé de ações */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--surface-subcard)]/35 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-1">
                    {loan.has_materialized_installments ? (
                      <>
                        {loan.status !== 'open' && (
                          <button
                            type="button"
                            onClick={() => handleOpenHistory(loan)}
                            className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                            title="Ver parcelas geradas"
                          >
                            <ListChecks className="h-3.5 w-3.5" />
                            <span>
                              Parcelas ({loan.generated_installments_count})
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => navigate(getLoanTransactionsUrl(loan))}
                          className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium text-cyan-700 transition-colors hover:bg-cyan-50 hover:text-cyan-800 dark:text-cyan-300 dark:hover:bg-cyan-950/40 dark:hover:text-cyan-200 cursor-pointer"
                          title="Ver parcelas no extrato de Lançamentos"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>Ver no Extrato</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleOpenHistory(loan)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                        title="Ver histórico de pagamentos"
                      >
                        <History className="h-3.5 w-3.5" />
                        <span>Histórico ({loan.payments_count})</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleOpenEdit(loan)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                      title="Editar empréstimo"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Editar</span>
                    </button>

                    {loan.status === 'open' ? (
                      <button
                        type="button"
                        disabled={isBusyStatus}
                        onClick={() =>
                          void handleStatusChange(loan, 'cancelled')
                        }
                        className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                        title={
                          loan.has_materialized_installments
                            ? 'Cancelar empréstimo (remove parcelas pendentes)'
                            : 'Cancelar empréstimo'
                        }
                      >
                        <Ban className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Cancelar</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusyStatus}
                        onClick={() => void handleStatusChange(loan, 'open')}
                        className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                        title="Reabrir empréstimo"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Reabrir</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setDeletingLoan(loan)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400 cursor-pointer"
                      title="Excluir empréstimo"
                      aria-label={`Excluir empréstimo de ${loan.counterparty_name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {loan.status === 'open' &&
                    (loan.has_materialized_installments ? (
                      <button
                        type="button"
                        onClick={() => handleOpenHistory(loan)}
                        className={cn(
                          'inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 cursor-pointer',
                          isLent
                            ? 'bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400'
                            : loansTheme.cta,
                        )}
                      >
                        <ListChecks className="h-3.5 w-3.5" />
                        Ver parcelas / Efetivar
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleOpenPayment(loan)}
                        className={cn(
                          'inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 cursor-pointer',
                          isLent
                            ? 'bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400'
                            : loansTheme.cta,
                        )}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {isLent
                          ? 'Registrar recebimento'
                          : 'Registrar pagamento'}
                      </button>
                    ))}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Drawer Parcelas / Histórico (antes do modal de pagamento para sobreposição correta) */}
      <LoanHistoryDrawer
        loanId={historyLoanId}
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        disableEscape={paymentOpen}
        onNewPayment={(loan) => {
          handleOpenPayment(loan);
        }}
      />

      {/* Modal Criar / Editar Empréstimo */}
      <LoanFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        loan={editingLoan}
        defaultDirection={activeTab === 'borrowed_open' ? 'borrowed' : 'lent'}
      />

      {/* Modal Registrar Pagamento / Recebimento (empréstimos legados) */}
      <LoanPaymentDialog
        open={paymentOpen}
        onOpenChange={setPaymentOpen}
        loan={paymentLoan}
      />

      {/* Confirmação de Exclusão */}
      <Dialog
        open={deletingLoan !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setDeletingLoan(null);
        }}
        title="Excluir empréstimo"
        description={
          deletingLoan?.has_materialized_installments
            ? 'Esta ação remove o empréstimo e todas as parcelas geradas vinculadas a ele.'
            : 'Esta ação remove o empréstimo e o histórico de pagamentos manuais vinculados.'
        }
        className="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            Tem certeza que deseja excluir o empréstimo com{' '}
            <strong className="font-semibold text-slate-900 dark:text-slate-100">
              {deletingLoan?.counterparty_name}
            </strong>
            ?{' '}
            {deletingLoan?.has_materialized_installments
              ? 'As parcelas geradas nos Lançamentos para este empréstimo também serão removidas e o saldo das contas será recalculado.'
              : 'Lançamentos avulsos já criados nas contas bancárias permanecerão intactos.'}
          </p>
          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeletingLoan(null)}
              disabled={deleteLoanMutation.isPending}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleConfirmDelete()}
              disabled={deleteLoanMutation.isPending}
            >
              {deleteLoanMutation.isPending
                ? 'Excluindo...'
                : 'Excluir empréstimo'}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
