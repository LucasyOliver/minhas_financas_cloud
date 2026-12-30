import * as React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeftRight,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  DollarSign,
  Filter,
  FolderInput,
  MinusCircle,
  Paperclip,
  Pencil,
  Plus,
  PlusCircle,
  Receipt,
  Repeat,
  RotateCcw,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';

import { transactionsApi } from '@/api/transactions';
import { EmptyState } from '@/components/shared/EmptyState';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { PageHeaderAccent } from '@/components/shared/PageHeaderAccent';
import { useToast } from '@/components/shared/ToastProvider';
import { RecurrenceScopeDialog } from '@/components/transactions/RecurrenceScopeDialog';
import { TransactionDrawer } from '@/components/transactions/TransactionDrawer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, SubCard } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/form-controls';
import { useAccounts } from '@/hooks/useAccounts';
import { useCards } from '@/hooks/useCards';
import { useCategories, useTags } from '@/hooks/useCategories';
import {
  useBatchDeleteTransactions,
  useBatchTransactionEffective,
  useBatchUpdateTransactions,
  useDeleteTransaction,
  useToggleTransactionEffective,
  useTransactions,
} from '@/hooks/useTransactions';
import { MONTH_NAMES_PT } from '@/lib/currency';
import { type DomainKey, getDomainTheme } from '@/lib/domainTheme';
import { cn } from '@/lib/utils';
import { CategoryIcon } from '@/pages/Categories/CategoryFormDialog';
import { useAppState } from '@/stores/appStore';
import { ApiError } from '@/types/common';
import type {
  CreateTxType,
  DateReference,
  RecurrenceScope,
  RecurrenceType,
  TransactionOut,
  TransactionSortBy,
  TransactionStatusFilter,
  TxType,
} from '@/types/transactions';

const PAGE_SIZE = 50;

function formatISODateBR(iso: string | null): string {
  if (!iso) return '—';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatShortDateBR(iso: string | null): string {
  if (!iso) return '';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}`;
}

function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isValidCreateTxType(value: string | null): value is CreateTxType {
  return value === 'expense' || value === 'income' || value === 'transfer';
}

function isValidTxType(value: string | null): value is TxType {
  return (
    value === 'expense' ||
    value === 'income' ||
    value === 'transfer' ||
    value === 'invoice_payment'
  );
}

interface ParsedSourceFilter {
  accountId?: number;
  creditCardId?: number;
  debitOnly?: boolean;
  creditOnly?: boolean;
}

function parseSourceFilter(value: string): ParsedSourceFilter {
  if (value === 'all_accounts') {
    return { debitOnly: true };
  }
  if (value === 'all_cards') {
    return { creditOnly: true };
  }
  if (value.startsWith('account:')) {
    const id = Number.parseInt(value.slice('account:'.length), 10);
    if (Number.isInteger(id) && id > 0) {
      return { accountId: id };
    }
  }
  if (value.startsWith('card:')) {
    const id = Number.parseInt(value.slice('card:'.length), 10);
    if (Number.isInteger(id) && id > 0) {
      return { creditCardId: id };
    }
  }
  return {};
}

function resolveSourceFilterFromSearch(search: string): string {
  const params = new URLSearchParams(search);
  const urlCreditCardId = params.get('credit_card_id');
  if (urlCreditCardId && /^\d+$/.test(urlCreditCardId)) {
    return `card:${urlCreditCardId}`;
  }
  const urlAccountId = params.get('account_id');
  if (urlAccountId && /^\d+$/.test(urlAccountId)) {
    return `account:${urlAccountId}`;
  }
  if (params.get('credit_only') === 'true') {
    return 'all_cards';
  }
  if (params.get('debit_only') === 'true') {
    return 'all_accounts';
  }
  return '';
}

export function TransactionsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { toast } = useToast();
  const {
    activeProfileId,
    year,
    month,
    searchQuery,
    setSearchQuery,
    openTransactionDrawer,
  } = useAppState();

  // Filter state
  const [typeFilter, setTypeFilter] = React.useState<TxType | ''>('');
  const [statusFilter, setStatusFilter] =
    React.useState<TransactionStatusFilter>('all');
  const [recurrenceFilter, setRecurrenceFilter] = React.useState<
    RecurrenceType | ''
  >('');
  const [sourceFilter, setSourceFilter] = React.useState<string>(() =>
    resolveSourceFilterFromSearch(location.search),
  );
  const [categoryFilter, setCategoryFilter] = React.useState<string>('');
  const [tagFilter, setTagFilter] = React.useState<string>('');
  const [dateReference, setDateReference] =
    React.useState<DateReference>('due');
  const [sortBy, setSortBy] = React.useState<TransactionSortBy>('date_due_asc');
  const [page, setPage] = React.useState<number>(1);

  // Selection & UI state
  const [selectedIds, setSelectedIds] = React.useState<Set<number>>(
    () => new Set(),
  );
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [drawerInitialType, setDrawerInitialType] =
    React.useState<CreateTxType>('expense');
  const [editingTx, setEditingTx] = React.useState<TransactionOut | null>(null);
  const [deletingTx, setDeletingTx] = React.useState<TransactionOut | null>(
    null,
  );
  const [togglingId, setTogglingId] = React.useState<number | null>(null);
  const [detailsOpen, setDetailsOpen] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [batchCategoryOpen, setBatchCategoryOpen] = React.useState(false);
  const [batchCategoryValue, setBatchCategoryValue] = React.useState<string>('');
  const [batchCategoryError, setBatchCategoryError] = React.useState<string | null>(
    null,
  );
  const [batchDeleteOpen, setBatchDeleteOpen] = React.useState(false);
  const [batchDeleteError, setBatchDeleteError] = React.useState<string | null>(
    null,
  );

  // URL search params & navigation state integration (?account_id=, ?credit_card_id=, ?debit_only=, ?credit_only=, ?new=1, ?type=, ?category_id=)
  React.useEffect(() => {
    const params = new URLSearchParams(location.search);
    const state = location.state as {
      openCreate?: boolean;
      initialType?: CreateTxType;
    } | null;

    setSourceFilter(resolveSourceFilterFromSearch(location.search));

    const urlCategoryId = params.get('category_id');
    if (urlCategoryId && /^\d+$/.test(urlCategoryId)) {
      setCategoryFilter(urlCategoryId);
    }

    const urlRecurrence = params.get('recurrence_type');
    if (
      urlRecurrence === 'variable' ||
      urlRecurrence === 'fixed' ||
      urlRecurrence === 'installment'
    ) {
      setRecurrenceFilter(urlRecurrence);
    }

    const urlTagId = params.get('tag_id');
    if (urlTagId && /^\d+$/.test(urlTagId)) {
      setTagFilter(urlTagId);
    }

    const urlIsEffective = params.get('is_effective');
    const urlStatus = params.get('status');
    if (urlIsEffective === 'true') {
      setStatusFilter('effective');
    } else if (urlIsEffective === 'false') {
      setStatusFilter('pending');
    } else if (
      urlStatus === 'effective' ||
      urlStatus === 'pending' ||
      urlStatus === 'all'
    ) {
      setStatusFilter(urlStatus);
    }

    const urlType = params.get('type');
    const wantsNew = params.get('new') === '1' || state?.openCreate === true;

    if (wantsNew) {
      const resolvedInitialType: CreateTxType = state?.initialType
        ? state.initialType
        : isValidCreateTxType(urlType)
          ? urlType
          : 'expense';
      setEditingTx(null);
      setDrawerInitialType(resolvedInitialType);
      setDrawerOpen(true);

      // Clean one-shot query params while preserving persistent filter params like account_id
      params.delete('new');
      if (isValidCreateTxType(urlType)) {
        params.delete('type');
      }
      const nextSearch = params.toString();
      navigate(
        nextSearch ? `${location.pathname}?${nextSearch}` : location.pathname,
        { replace: true, state: null },
      );
    } else if (isValidTxType(urlType)) {
      setTypeFilter(urlType);
    }
  }, [location.pathname, location.search, location.state, navigate]);

  const trimmedSearch = searchQuery.trim();

  // Reset pagination & selection when filters or period change
  React.useEffect(() => {
    setPage(1);
    setSelectedIds(new Set());
  }, [
    year,
    month,
    typeFilter,
    statusFilter,
    recurrenceFilter,
    sourceFilter,
    categoryFilter,
    tagFilter,
    dateReference,
    sortBy,
    trimmedSearch,
  ]);

  // Reference data for filter dropdowns
  const { data: accountsData } = useAccounts({
    year,
    month,
    include_archived: false,
  });
  const accounts = accountsData?.items ?? [];
  const { data: cardsData } = useCards({
    year,
    month,
    include_archived: false,
  });
  const cards = cardsData?.items ?? [];
  const { data: expenseCategories = [] } = useCategories({
    type: 'expense',
    include_archived: false,
  });
  const { data: incomeCategories = [] } = useCategories({
    type: 'income',
    include_archived: false,
  });
  const { data: tags = [] } = useTags(false);

  // Main transactions query
  const parsedSourceFilter = React.useMemo(
    () => parseSourceFilter(sourceFilter),
    [sourceFilter],
  );
  const parsedCategoryFilter = categoryFilter
    ? Number.parseInt(categoryFilter, 10)
    : undefined;
  const parsedTagFilter = tagFilter
    ? Number.parseInt(tagFilter, 10)
    : undefined;

  const { data, isLoading, isError, error, refetch } = useTransactions({
    year,
    month,
    date_reference: dateReference,
    type: typeFilter || undefined,
    status: statusFilter,
    recurrence_type: recurrenceFilter || undefined,
    account_id: parsedSourceFilter.accountId,
    credit_card_id: parsedSourceFilter.creditCardId,
    debit_only: parsedSourceFilter.debitOnly,
    credit_only: parsedSourceFilter.creditOnly,
    category_id: parsedCategoryFilter,
    tag_ids: parsedTagFilter !== undefined ? [parsedTagFilter] : undefined,
    search: trimmedSearch || undefined,
    sort_by: sortBy,
    page,
    page_size: PAGE_SIZE,
  });

  const toggleEffectiveMutation = useToggleTransactionEffective();
  const batchEffectiveMutation = useBatchTransactionEffective();
  const batchUpdateMutation = useBatchUpdateTransactions();
  const batchDeleteMutation = useBatchDeleteTransactions();
  const deleteMutation = useDeleteTransaction();

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const summary = data?.summary ?? {
    income_effective_cents: 0,
    income_pending_cents: 0,
    expense_effective_cents: 0,
    expense_pending_cents: 0,
    net_effective_cents: 0,
    net_projected_cents: 0,
  };

  const hasActiveFilters =
    typeFilter !== '' ||
    statusFilter !== 'all' ||
    recurrenceFilter !== '' ||
    sourceFilter !== '' ||
    categoryFilter !== '' ||
    tagFilter !== '' ||
    dateReference !== 'due' ||
    sortBy !== 'date_due_asc';

  const handleSourceFilterChange = (nextValue: string) => {
    setSourceFilter(nextValue);
    const params = new URLSearchParams(location.search);
    params.delete('account_id');
    params.delete('credit_card_id');
    params.delete('debit_only');
    params.delete('credit_only');

    const parsed = parseSourceFilter(nextValue);
    if (parsed.accountId !== undefined) {
      params.set('account_id', String(parsed.accountId));
    } else if (parsed.creditCardId !== undefined) {
      params.set('credit_card_id', String(parsed.creditCardId));
    } else if (parsed.debitOnly) {
      params.set('debit_only', 'true');
    } else if (parsed.creditOnly) {
      params.set('credit_only', 'true');
    }

    const nextSearch = params.toString();
    navigate(
      nextSearch ? `${location.pathname}?${nextSearch}` : location.pathname,
      { replace: true },
    );
  };

  const handleClearFilters = () => {
    setTypeFilter('');
    setStatusFilter('all');
    setRecurrenceFilter('');
    setSourceFilter('');
    setCategoryFilter('');
    setTagFilter('');
    setDateReference('due');
    setSortBy('date_due_asc');
    if (location.search) {
      navigate(location.pathname, { replace: true });
    }
  };

  const handleOpenCreate = (initialType: CreateTxType = 'expense') => {
    setActionError(null);
    setEditingTx(null);
    setDrawerInitialType(initialType);
    setDrawerOpen(true);
  };

  const handleOpenEdit = (tx: TransactionOut) => {
    setActionError(null);
    setEditingTx(tx);
    setDrawerOpen(true);
  };

  const handleToggleEffective = async (tx: TransactionOut) => {
    setActionError(null);
    setTogglingId(tx.id);
    try {
      const nextEffective = !tx.is_effective;
      await toggleEffectiveMutation.mutateAsync({
        id: tx.id,
        payload: {
          is_effective: nextEffective,
          date_effective: nextEffective ? getTodayISO() : null,
        },
      });
    } catch (err) {
      if (err instanceof ApiError) {
        setActionError(err.message);
      } else {
        setActionError('Não foi possível alterar a situação do lançamento.');
      }
    } finally {
      setTogglingId(null);
    }
  };

  const handleBatchEffective = async (isEffective: boolean) => {
    if (selectedIds.size === 0) return;
    setActionError(null);
    try {
      await batchEffectiveMutation.mutateAsync({
        transaction_ids: Array.from(selectedIds),
        is_effective: isEffective,
        date_effective: isEffective ? getTodayISO() : null,
      });
      setSelectedIds(new Set());
      toast.success(
        isEffective
          ? 'Lançamentos efetivados com sucesso.'
          : 'Lançamentos marcados como pendentes.',
      );
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Não foi possível atualizar os lançamentos selecionados.';
      setActionError(msg);
      toast.error('Erro na ação em lote', msg);
    }
  };

  const handleOpenBatchCategory = () => {
    setBatchCategoryError(null);
    setBatchCategoryValue('');
    setBatchCategoryOpen(true);
  };

  const handleSubmitBatchCategory = async (event: React.FormEvent) => {
    event.preventDefault();
    if (selectedIds.size === 0) return;
    if (!batchCategoryValue) {
      setBatchCategoryError('Selecione uma categoria ou escolha remover a categoria.');
      return;
    }

    setBatchCategoryError(null);
    setActionError(null);
    const ids = Array.from(selectedIds);
    const isClear = batchCategoryValue === '__clear__';

    try {
      const result = await batchUpdateMutation.mutateAsync(
        isClear
          ? { transaction_ids: ids, clear_category: true }
          : {
              transaction_ids: ids,
              category_id: Number.parseInt(batchCategoryValue, 10),
            },
      );
      setBatchCategoryOpen(false);
      setSelectedIds(new Set());
      toast.success(
        isClear
          ? `Categoria removida de ${result.affected_count} ${result.affected_count === 1 ? 'lançamento' : 'lançamentos'}.`
          : `Categoria atualizada em ${result.affected_count} ${result.affected_count === 1 ? 'lançamento' : 'lançamentos'}.`,
      );
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Não foi possível alterar a categoria dos lançamentos selecionados.';
      setBatchCategoryError(msg);
      toast.error('Não foi possível alterar a categoria', msg);
    }
  };

  const handleOpenBatchDelete = () => {
    setBatchDeleteError(null);
    setBatchDeleteOpen(true);
  };

  const handleConfirmBatchDelete = async () => {
    if (selectedIds.size === 0) return;
    setBatchDeleteError(null);
    setActionError(null);
    try {
      const result = await batchDeleteMutation.mutateAsync({
        transaction_ids: Array.from(selectedIds),
      });
      setBatchDeleteOpen(false);
      setSelectedIds(new Set());
      toast.success(
        `${result.affected_count} ${result.affected_count === 1 ? 'lançamento excluído' : 'lançamentos excluídos'} com sucesso.`,
      );
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Não foi possível excluir os lançamentos selecionados.';
      setBatchDeleteError(msg);
      toast.error('Não foi possível excluir selecionados', msg);
    }
  };

  const handleConfirmDelete = async (scope: RecurrenceScope = 'only_this') => {
    if (!deletingTx) return;
    setActionError(null);
    try {
      await deleteMutation.mutateAsync({ id: deletingTx.id, scope });
      setSelectedIds((prev) => {
        if (!prev.has(deletingTx.id)) return prev;
        const next = new Set(prev);
        next.delete(deletingTx.id);
        return next;
      });
      setDeletingTx(null);
    } catch (err) {
      setDeletingTx(null);
      if (err instanceof ApiError) {
        setActionError(err.message);
      } else {
        setActionError('Não foi possível excluir o lançamento.');
      }
    }
  };

  const allOnPageSelected =
    items.length > 0 && items.every((tx) => selectedIds.has(tx.id));
  const someOnPageSelected =
    items.some((tx) => selectedIds.has(tx.id)) && !allOnPageSelected;

  const toggleSelectAllOnPage = () => {
    if (allOnPageSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map((tx) => tx.id)));
    }
  };

  const toggleSelectRow = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const monthLabel = `${MONTH_NAMES_PT[month - 1] ?? ''} de ${year}`;
  const startItemIndex = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const endItemIndex = Math.min(total, page * PAGE_SIZE);

  const isDeletingRecurring =
    deletingTx !== null &&
    (deletingTx.recurrence_type === 'fixed' ||
      deletingTx.recurrence_type === 'installment');

  const selectedItems = React.useMemo(
    () => items.filter((tx) => selectedIds.has(tx.id)),
    [items, selectedIds],
  );
  const selectedHasTransferOrPayment = selectedItems.some(
    (tx) => tx.type === 'transfer' || tx.type === 'invoice_payment',
  );
  const selectedHasMixedTypes =
    selectedItems.some((tx) => tx.type === 'expense') &&
    selectedItems.some((tx) => tx.type === 'income');

  const activeDomain: DomainKey =
    typeFilter === 'expense'
      ? 'expenses'
      : typeFilter === 'income'
        ? 'income'
        : 'transactions';
  const theme = getDomainTheme(activeDomain);

  return (
    <div className="flex min-h-full flex-col gap-4">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-stretch gap-3">
          <PageHeaderAccent domain={activeDomain} />
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Lançamentos
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Extrato mensal — {monthLabel}
              {data
                ? ` · ${total} ${total === 1 ? 'lançamento' : 'lançamentos'}`
                : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {trimmedSearch && (
            <Badge variant="secondary" className="gap-1.5 py-1 pr-1.5">
              <span>Busca: &ldquo;{trimmedSearch}&rdquo;</span>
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

          <Button
            onClick={() => handleOpenCreate('expense')}
            className={theme.cta}
          >
            <Plus className="h-4 w-4" />
            Novo lançamento
          </Button>
        </div>
      </div>

      {/* Barra de ações em lote */}
      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/80 px-4 py-2.5 text-sm dark:border-blue-900/70 dark:bg-blue-950/40">
          <div className="flex items-center gap-2 text-xs font-medium text-blue-800 dark:text-blue-200">
            <CheckCircle2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <span>
              {selectedIds.size}{' '}
              {selectedIds.size === 1
                ? 'lançamento selecionado'
                : 'lançamentos selecionados'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              className="bg-emerald-600 text-white hover:bg-emerald-700"
              disabled={batchEffectiveMutation.isPending}
              onClick={() => void handleBatchEffective(true)}
            >
              <Check className="h-3.5 w-3.5" />
              Efetivar selecionados
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={batchEffectiveMutation.isPending}
              onClick={() => void handleBatchEffective(false)}
            >
              <Clock className="h-3.5 w-3.5" />
              Desefetivar selecionados
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={batchUpdateMutation.isPending}
              onClick={handleOpenBatchCategory}
            >
              <FolderInput className="h-3.5 w-3.5" />
              Alterar categoria
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={batchDeleteMutation.isPending}
              onClick={handleOpenBatchDelete}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Excluir selecionados
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setSelectedIds(new Set())}
            >
              Limpar
            </Button>
          </div>
        </div>
      )}

      {/* Alerta de erro */}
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
            aria-label="Fechar erro"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Barra de filtros inline */}
      <Card className="space-y-2.5 p-3.5">
        {/* Linha 1: Tipo, Situação, Recorrência, Limpar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Tipo */}
            <div className="inline-flex gap-0.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subcard)] p-0.5">
              {(
                [
                  { value: '', label: 'Todos', domain: 'transactions' },
                  { value: 'expense', label: 'Despesas', domain: 'expenses' },
                  { value: 'income', label: 'Receitas', domain: 'income' },
                  {
                    value: 'transfer',
                    label: 'Transferências',
                    domain: 'accounts',
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => setTypeFilter(opt.value)}
                  className={cn(
                    'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                    typeFilter === opt.value
                      ? getDomainTheme(opt.domain).pillActive
                      : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Situação */}
            <div className="inline-flex gap-0.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subcard)] p-0.5">
              {(
                [
                  { value: 'all', label: 'Todas' },
                  { value: 'effective', label: 'Efetivadas' },
                  { value: 'pending', label: 'Pendentes' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setStatusFilter(opt.value)}
                  className={cn(
                    'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                    statusFilter === opt.value
                      ? theme.pillActive
                      : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Recorrência */}
            <div className="inline-flex gap-0.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subcard)] p-0.5">
              {(
                [
                  { value: '', label: 'Todas' },
                  { value: 'variable', label: 'Variáveis' },
                  { value: 'fixed', label: 'Fixas' },
                  { value: 'installment', label: 'Parceladas' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => setRecurrenceFilter(opt.value)}
                  className={cn(
                    'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                    recurrenceFilter === opt.value
                      ? theme.pillActive
                      : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {hasActiveFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleClearFilters}
              className="text-xs text-slate-500 hover:text-slate-900 dark:text-slate-400"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Limpar filtros
            </Button>
          )}
        </div>

        {/* Linha 2: Conta/Cartão, Categoria, Tag, Data de referência, Ordenação */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {/* Conta ou Cartão */}
          <select
            aria-label="Filtrar por conta ou cartão"
            value={sourceFilter}
            onChange={(e) => handleSourceFilterChange(e.target.value)}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]"
          >
            <option value="">Todas as contas e cartões</option>
            <option value="all_accounts">Somente contas</option>
            <option value="all_cards">Todos os cartões de crédito</option>
            {accounts.length > 0 && (
              <optgroup label="Contas">
                {accounts.map((acc) => (
                  <option key={`acc-${acc.id}`} value={`account:${acc.id}`}>
                    {acc.name}
                  </option>
                ))}
              </optgroup>
            )}
            {cards.length > 0 && (
              <optgroup label="Cartões de crédito">
                {cards.map((card) => (
                  <option key={`card-${card.id}`} value={`card:${card.id}`}>
                    💳 {card.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>

          {/* Categoria */}
          <select
            aria-label="Filtrar por categoria"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]"
          >
            <option value="">Todas as categorias</option>
            {expenseCategories.length > 0 && (
              <optgroup label="Despesas">
                {expenseCategories.flatMap((cat) => [
                  <option key={`exp-${cat.id}`} value={String(cat.id)}>
                    {cat.name}
                  </option>,
                  ...cat.subcategories
                    .filter((sub) => !sub.is_archived)
                    .map((sub) => (
                      <option key={`exp-sub-${sub.id}`} value={String(sub.id)}>
                        ↳ {sub.name}
                      </option>
                    )),
                ])}
              </optgroup>
            )}
            {incomeCategories.length > 0 && (
              <optgroup label="Receitas">
                {incomeCategories.flatMap((cat) => [
                  <option key={`inc-${cat.id}`} value={String(cat.id)}>
                    {cat.name}
                  </option>,
                  ...cat.subcategories
                    .filter((sub) => !sub.is_archived)
                    .map((sub) => (
                      <option key={`inc-sub-${sub.id}`} value={String(sub.id)}>
                        ↳ {sub.name}
                      </option>
                    )),
                ])}
              </optgroup>
            )}
          </select>

          {/* Tag */}
          <select
            aria-label="Filtrar por tag"
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]"
          >
            <option value="">Todas as tags</option>
            {tags.map((tag) => (
              <option key={tag.id} value={String(tag.id)}>
                #{tag.name}
              </option>
            ))}
          </select>

          {/* Data de referência */}
          <select
            aria-label="Data de referência"
            value={dateReference}
            onChange={(e) => setDateReference(e.target.value as DateReference)}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]"
          >
            <option value="due">Ref.: Vencimento</option>
            <option value="transaction">Ref.: Lançamento</option>
            <option value="effective">Ref.: Efetivação</option>
          </select>

          {/* Ordenação */}
          <select
            aria-label="Ordenação"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as TransactionSortBy)}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]"
          >
            <option value="date_due_asc">Vencimento (crescente)</option>
            <option value="date_due_desc">Vencimento (decrescente)</option>
            <option value="date_transaction_desc">Lançamento (mais recente)</option>
            <option value="amount_desc">Maior valor</option>
            <option value="amount_asc">Menor valor</option>
          </select>
        </div>
      </Card>

      {/* Tabela principal de alta densidade */}
      <Card className="flex-1 overflow-hidden">
        {isError ? (
          <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
            <AlertCircle className="h-8 w-8 text-red-500" />
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Erro ao carregar lançamentos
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
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400">
                    <th className="w-10 py-3 pl-4 pr-2 text-center">
                      <input
                        type="checkbox"
                        checked={allOnPageSelected}
                        ref={(el) => {
                          if (el) el.indeterminate = someOnPageSelected;
                        }}
                        onChange={toggleSelectAllOnPage}
                        disabled={items.length === 0}
                        aria-label="Selecionar todos da página"
                        className="h-4 w-4 rounded border-slate-300 accent-blue-600 cursor-pointer"
                      />
                    </th>
                    <th className="w-16 px-2 py-3 text-center font-medium">
                      Situação
                    </th>
                    <th className="w-32 px-3 py-3 text-left font-medium">
                      Data
                    </th>
                    <th className="px-3 py-3 text-left font-medium">
                      Descrição
                    </th>
                    <th className="w-48 px-3 py-3 text-left font-medium">
                      Categoria
                    </th>
                    <th className="w-48 px-3 py-3 text-left font-medium">
                      Conta
                    </th>
                    <th className="w-36 px-3 py-3 text-right font-medium">
                      Valor
                    </th>
                    <th className="w-32 py-3 pl-2 pr-4 text-right font-medium">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {isLoading ? (
                    Array.from({ length: 7 }).map((_, idx) => (
                      <tr key={idx} className="animate-pulse">
                        <td className="py-3 pl-4 pr-2 text-center">
                          <div className="mx-auto h-4 w-4 rounded bg-slate-200 dark:bg-slate-800" />
                        </td>
                        <td className="px-2 py-3 text-center">
                          <div className="mx-auto h-6 w-6 rounded-full bg-slate-200 dark:bg-slate-800" />
                        </td>
                        <td className="px-3 py-3">
                          <div className="h-4 w-20 rounded bg-slate-200 dark:bg-slate-800" />
                        </td>
                        <td className="px-3 py-3">
                          <div className="h-4 w-48 rounded bg-slate-200 dark:bg-slate-800" />
                        </td>
                        <td className="px-3 py-3">
                          <div className="h-4 w-28 rounded bg-slate-100 dark:bg-slate-800/70" />
                        </td>
                        <td className="px-3 py-3">
                          <div className="h-4 w-24 rounded bg-slate-100 dark:bg-slate-800/70" />
                        </td>
                        <td className="px-3 py-3 text-right">
                          <div className="ml-auto h-4 w-20 rounded bg-slate-200 dark:bg-slate-800" />
                        </td>
                        <td className="py-3 pl-2 pr-4 text-right">
                          <div className="ml-auto h-4 w-12 rounded bg-slate-100 dark:bg-slate-800/70" />
                        </td>
                      </tr>
                    ))
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-0">
                        <EmptyState
                          domain={activeDomain}
                          icon={
                            hasActiveFilters || trimmedSearch ? (
                              <Filter className="h-5 w-5" />
                            ) : (
                              <Receipt className="h-5 w-5" />
                            )
                          }
                          title={
                            hasActiveFilters || trimmedSearch
                              ? 'Nenhum lançamento encontrado com os filtros atuais'
                              : `Nenhum lançamento em ${monthLabel}`
                          }
                          description={
                            hasActiveFilters || trimmedSearch
                              ? 'Tente ajustar os filtros ou mudar o período selecionado.'
                              : 'Registre sua primeira receita, despesa ou transferência deste mês.'
                          }
                          actionLabel={
                            hasActiveFilters
                              ? 'Limpar filtros'
                              : trimmedSearch
                                ? 'Limpar busca'
                                : '+ Novo lançamento'
                          }
                          onAction={
                            hasActiveFilters
                              ? handleClearFilters
                              : trimmedSearch
                                ? () => setSearchQuery('')
                                : () => handleOpenCreate('expense')
                          }
                        />
                      </td>
                    </tr>
                  ) : (
                    items.map((tx) => {
                      const isSelected = selectedIds.has(tx.id);
                      const isRowToggling = togglingId === tx.id;
                      const showTxDateHint =
                        tx.date_transaction !== tx.date_due;
                      const showEffectiveHint =
                        tx.is_effective &&
                        tx.date_effective &&
                        tx.date_effective !== tx.date_due;

                      const dateTooltipLines = [
                        `Vencimento: ${formatISODateBR(tx.date_due)}`,
                        `Lançamento: ${formatISODateBR(tx.date_transaction)}`,
                        tx.is_effective
                          ? `Efetivação: ${formatISODateBR(tx.date_effective)}`
                          : 'Situação: Pendente',
                      ].join('\n');

                      return (
                        <tr
                          key={tx.id}
                          className={cn(
                            'group transition-colors hover:bg-slate-50/90 dark:hover:bg-slate-800/40',
                            isSelected &&
                              'bg-blue-50/50 dark:bg-blue-950/20',
                          )}
                        >
                          {/* Checkbox */}
                          <td className="py-3 pl-4 pr-2 text-center">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectRow(tx.id)}
                              aria-label={`Selecionar ${tx.description}`}
                              className="h-4 w-4 rounded border-slate-300 accent-blue-600 cursor-pointer"
                            />
                          </td>

                          {/* Situação (botão circular clicável) */}
                          <td className="px-2 py-3 text-center">
                            <button
                              type="button"
                              disabled={isRowToggling}
                              onClick={() => void handleToggleEffective(tx)}
                              title={
                                tx.is_effective
                                  ? `Efetivado em ${formatISODateBR(tx.date_effective)} — clique para marcar como pendente`
                                  : 'Pendente — clique para efetivar agora'
                              }
                              aria-label={
                                tx.is_effective
                                  ? `Desefetivar ${tx.description}`
                                  : `Efetivar ${tx.description}`
                              }
                              className={cn(
                                'mx-auto flex h-6 w-6 items-center justify-center rounded-full border transition-all cursor-pointer disabled:opacity-50',
                                tx.is_effective
                                  ? 'border-emerald-500 bg-emerald-500 text-white shadow-2xs hover:bg-emerald-600'
                                  : 'border-dashed border-amber-400 bg-amber-50/70 text-amber-600 hover:border-emerald-500 hover:bg-emerald-50 hover:text-emerald-600 dark:border-amber-600 dark:bg-amber-950/30 dark:text-amber-400',
                              )}
                            >
                              {tx.is_effective ? (
                                <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                              ) : (
                                <Clock className="h-3 w-3" />
                              )}
                            </button>
                          </td>

                          {/* Data */}
                          <td
                            className="px-3 py-3 align-middle"
                            title={dateTooltipLines}
                          >
                            <div className="text-xs font-medium tabular-nums text-slate-800 dark:text-slate-200">
                              {formatISODateBR(tx.date_due)}
                            </div>
                            {(showTxDateHint || showEffectiveHint) && (
                              <div className="mt-0.5 flex flex-wrap gap-x-2 text-[10px] tabular-nums text-slate-400 dark:text-slate-500">
                                {showTxDateHint && (
                                  <span>
                                    Lanç. {formatShortDateBR(tx.date_transaction)}
                                  </span>
                                )}
                                {showEffectiveHint && (
                                  <span>
                                    Efet. {formatShortDateBR(tx.date_effective)}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>

                          {/* Descrição + Badges + Anexo + Tags */}
                          <td className="px-3 py-3 align-middle">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium text-slate-900 dark:text-slate-100">
                                {tx.description}
                              </span>

                              {tx.recurrence_type === 'installment' &&
                                tx.installment_number !== null &&
                                tx.installment_total !== null && (
                                  <Badge
                                    variant="secondary"
                                    className="px-1.5 py-0 text-[10px] tabular-nums"
                                  >
                                    {tx.installment_number}/{tx.installment_total}
                                  </Badge>
                                )}

                              {tx.recurrence_type === 'fixed' && (
                                <Badge
                                  variant="default"
                                  className="gap-1 px-1.5 py-0 text-[10px]"
                                >
                                  <Repeat className="h-2.5 w-2.5" />
                                  Fixa
                                </Badge>
                              )}

                              {tx.ignore_in_totals && (
                                <Badge
                                  variant="outline"
                                  className="border-amber-300/80 bg-amber-50/70 px-1.5 py-0 text-[10px] text-amber-700 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-300"
                                  title="Mantida no saldo da conta, mas ignorada nos totais e gráficos"
                                >
                                  Ignorada
                                </Badge>
                              )}

                              {tx.notes && tx.notes.trim() !== '' && (
                                <span
                                  title={tx.notes}
                                  aria-label={`Observações: ${tx.notes}`}
                                  className="inline-flex items-center rounded p-0.5 text-amber-500 transition-colors hover:bg-amber-50 hover:text-amber-600 dark:text-amber-400 dark:hover:bg-amber-950/40 cursor-help"
                                >
                                  <StickyNote className="h-3.5 w-3.5" />
                                </span>
                              )}

                              {tx.has_attachment && (
                                <a
                                  href={transactionsApi.getAttachmentUrl(
                                    tx.id,
                                    activeProfileId,
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={
                                    tx.attachment_filename
                                      ? `Abrir comprovante: ${tx.attachment_filename}`
                                      : 'Abrir comprovante'
                                  }
                                  className="inline-flex items-center rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-blue-600 dark:hover:bg-slate-800 dark:hover:text-blue-400"
                                >
                                  <Paperclip className="h-3.5 w-3.5" />
                                </a>
                              )}
                            </div>

                            {tx.tags.length > 0 && (
                              <div className="mt-1 flex flex-wrap items-center gap-1">
                                {tx.tags.map((tag) => (
                                  <span
                                    key={tag.id}
                                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.25 text-[10px] font-medium text-white"
                                    style={{
                                      backgroundColor: tag.color || '#64748B',
                                    }}
                                  >
                                    {tag.name}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>

                          {/* Categoria */}
                          <td className="px-3 py-3 align-middle">
                            {tx.type === 'transfer' ? (
                              <div className="flex items-center gap-2 text-xs text-blue-600 dark:text-blue-400">
                                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-100 dark:bg-blue-950">
                                  <ArrowLeftRight className="h-3 w-3" />
                                </span>
                                <span className="font-medium">Transferência</span>
                              </div>
                            ) : tx.type === 'invoice_payment' ? (
                              <div className="flex items-center gap-2 text-xs text-violet-600 dark:text-violet-400">
                                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-violet-100 dark:bg-violet-950">
                                  <CreditCard className="h-3 w-3" />
                                </span>
                                <span className="font-medium">Pag. fatura</span>
                              </div>
                            ) : tx.category_name ? (
                              <div className="flex items-center gap-2">
                                <span
                                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white shadow-2xs"
                                  style={{
                                    backgroundColor:
                                      tx.category_color || '#64748B',
                                  }}
                                >
                                  <CategoryIcon
                                    name={tx.category_icon || 'tag'}
                                    className="h-3 w-3"
                                  />
                                </span>
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-medium text-slate-800 dark:text-slate-200">
                                    {tx.category_name}
                                  </p>
                                  {tx.parent_category_name && (
                                    <p className="truncate text-[10px] text-slate-400 dark:text-slate-500">
                                      {tx.parent_category_name}
                                    </p>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </td>

                          {/* Conta */}
                          <td className="px-3 py-3 align-middle">
                            {tx.type === 'transfer' ? (
                              <div className="flex items-center gap-1 text-xs text-slate-700 dark:text-slate-300">
                                <span className="truncate max-w-[84px]">
                                  {tx.account_name ?? '—'}
                                </span>
                                <ArrowRight className="h-3 w-3 shrink-0 text-blue-500" />
                                <span className="truncate max-w-[84px]">
                                  {tx.destination_account_name ?? '—'}
                                </span>
                              </div>
                            ) : tx.credit_card_name ? (
                              <div className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                                <CreditCard className="h-3.5 w-3.5 shrink-0 text-violet-500" />
                                <span className="truncate">
                                  {tx.credit_card_name}
                                </span>
                              </div>
                            ) : (
                              <span className="block truncate text-xs text-slate-700 dark:text-slate-300">
                                {tx.account_name ?? '—'}
                              </span>
                            )}
                          </td>

                          {/* Valor */}
                          <td className="px-3 py-3 text-right whitespace-nowrap">
                            {tx.type === 'income' ? (
                              <MoneyValue
                                cents={Math.abs(tx.amount_cents)}
                                signed
                                tone="income"
                                size="sm"
                              />
                            ) : tx.type === 'transfer' ? (
                              <MoneyValue
                                cents={Math.abs(tx.amount_cents)}
                                tone="inherit"
                                size="sm"
                                className="text-blue-600 dark:text-blue-400"
                              />
                            ) : (
                              <MoneyValue
                                cents={-Math.abs(tx.amount_cents)}
                                tone="expense"
                                size="sm"
                              />
                            )}
                          </td>

                          {/* Ações */}
                          <td className="py-3 pl-2 pr-4 text-right">
                            <div className="inline-flex items-center justify-end gap-1">
                              {tx.type !== 'invoice_payment' && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  onClick={() => {
                                    setDrawerOpen(false);
                                    openTransactionDrawer({ duplicateFrom: tx });
                                  }}
                                  title="Duplicar lançamento"
                                  aria-label={`Duplicar ${tx.description}`}
                                >
                                  <Copy className="h-3.5 w-3.5" />
                                </Button>
                              )}
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => handleOpenEdit(tx)}
                                title="Editar lançamento"
                                aria-label={`Editar ${tx.description}`}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                className="text-slate-500 hover:bg-red-50 hover:text-red-600 dark:text-slate-400 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                                onClick={() => setDeletingTx(tx)}
                                title="Excluir lançamento"
                                aria-label={`Excluir ${tx.description}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Paginação */}
            {total > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <span>
                  Mostrando{' '}
                  <strong className="font-medium text-slate-700 dark:text-slate-200">
                    {startItemIndex}–{endItemIndex}
                  </strong>{' '}
                  de{' '}
                  <strong className="font-medium text-slate-700 dark:text-slate-200">
                    {total}
                  </strong>{' '}
                  {total === 1 ? 'lançamento' : 'lançamentos'}
                </span>

                {totalPages > 1 && (
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      Anterior
                    </Button>
                    <span className="px-2 tabular-nums text-slate-700 dark:text-slate-200">
                      Página {page} de {totalPages}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    >
                      Próxima
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </Card>

      {/* Barra flutuante inferior com resumo do período */}
      <div className="sticky bottom-0 z-20 mt-auto flex justify-end pt-2 pointer-events-none">
        <div className="pointer-events-auto relative flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-card)]/95 px-5 py-3 shadow-lg backdrop-blur-md">
          {detailsOpen && (
            <div className="absolute right-0 bottom-full mb-2 w-76 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] p-3.5 text-xs shadow-xl">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  Detalhamento do período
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
                    Receitas efetivadas
                  </span>
                  <MoneyValue
                    cents={summary.income_effective_cents}
                    tone="income"
                    size="xs"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">
                    Receitas pendentes
                  </span>
                  <MoneyValue
                    cents={summary.income_pending_cents}
                    tone="income"
                    size="xs"
                    className="opacity-80"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">
                    Despesas efetivadas
                  </span>
                  <MoneyValue
                    cents={summary.expense_effective_cents}
                    tone="expense"
                    size="xs"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">
                    Despesas pendentes
                  </span>
                  <MoneyValue
                    cents={summary.expense_pending_cents}
                    tone="expense"
                    size="xs"
                    className="opacity-80"
                  />
                </div>
                <div className="flex items-center justify-between border-t border-[var(--border-hairline)] pt-1.5">
                  <span className="font-medium text-slate-600 dark:text-slate-300">
                    Saldo previsto
                  </span>
                  <MoneyValue
                    cents={summary.net_projected_cents}
                    tone="auto"
                    size="xs"
                  />
                </div>
              </SubCard>
            </div>
          )}

          <div className="flex items-center gap-1.5 text-xs">
            <PlusCircle className="h-4 w-4 text-emerald-500" />
            <span className="text-[var(--text-secondary)]">Receitas:</span>
            <MoneyValue
              cents={
                summary.income_effective_cents + summary.income_pending_cents
              }
              tone="income"
              size="xs"
            />
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <MinusCircle className="h-4 w-4 text-red-500" />
            <span className="text-[var(--text-secondary)]">Despesas:</span>
            <MoneyValue
              cents={
                summary.expense_effective_cents + summary.expense_pending_cents
              }
              tone="expense"
              size="xs"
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
              Saldo efetivado:
            </span>
            <MoneyValue
              cents={summary.net_effective_cents}
              tone="auto"
              size="xs"
            />
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <Clock className="h-4 w-4 text-blue-500" />
            <span className="text-[var(--text-secondary)]">Previsto:</span>
            <MoneyValue
              cents={summary.net_projected_cents}
              tone="auto"
              size="xs"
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

      {/* Drawer de Criação / Edição */}
      <TransactionDrawer
        open={drawerOpen}
        onOpenChange={(nextOpen) => {
          setDrawerOpen(nextOpen);
          if (!nextOpen) setEditingTx(null);
        }}
        initialType={drawerInitialType}
        editingTransaction={editingTx}
        defaultAccountId={parsedSourceFilter.accountId ?? null}
        defaultCardId={parsedSourceFilter.creditCardId ?? null}
        initialUseCreditCard={parsedSourceFilter.creditCardId !== undefined}
      />

      {/* Modal de escopo ao excluir lançamento recorrente */}
      {isDeletingRecurring && deletingTx && (
        <RecurrenceScopeDialog
          open={true}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setDeletingTx(null);
          }}
          mode="delete"
          recurrenceType={deletingTx.recurrence_type}
          transactionDescription={deletingTx.description}
          isPending={deleteMutation.isPending}
          onConfirm={(scope) => void handleConfirmDelete(scope)}
        />
      )}

      {/* Modal de alteração de categoria em lote */}
      <Dialog
        open={batchCategoryOpen}
        onOpenChange={setBatchCategoryOpen}
        title="Alterar categoria em lote"
        description={`Aplicar nova categoria para ${selectedIds.size} ${selectedIds.size === 1 ? 'lançamento selecionado' : 'lançamentos selecionados'}.`}
        className="max-w-md"
      >
        <form onSubmit={handleSubmitBatchCategory} className="space-y-4">
          {batchCategoryError && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{batchCategoryError}</span>
            </div>
          )}

          {(selectedHasTransferOrPayment || selectedHasMixedTypes) && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              {selectedHasTransferOrPayment
                ? 'A seleção inclui transferências ou pagamentos de fatura, que não aceitam categoria.'
                : 'A seleção mistura despesas e receitas; escolha uma categoria compatível ou selecione lançamentos do mesmo tipo.'}
            </div>
          )}

          <div>
            <Label htmlFor="batch-category-select" className="mb-1.5">
              Nova categoria
            </Label>
            <select
              id="batch-category-select"
              value={batchCategoryValue}
              onChange={(e) => setBatchCategoryValue(e.target.value)}
              className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]"
            >
              <option
                value=""
                className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
              >
                Selecione uma categoria...
              </option>
              <option
                value="__clear__"
                className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
              >
                Sem categoria (limpar categoria)
              </option>
              {expenseCategories.length > 0 && (
                <optgroup label="Despesas">
                  {expenseCategories.flatMap((cat) => [
                    <option
                      key={`batch-exp-${cat.id}`}
                      value={String(cat.id)}
                      className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
                    >
                      {cat.name}
                    </option>,
                    ...cat.subcategories
                      .filter((sub) => !sub.is_archived)
                      .map((sub) => (
                        <option
                          key={`batch-exp-sub-${sub.id}`}
                          value={String(sub.id)}
                          className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
                        >
                          ↳ {sub.name}
                        </option>
                      )),
                  ])}
                </optgroup>
              )}
              {incomeCategories.length > 0 && (
                <optgroup label="Receitas">
                  {incomeCategories.flatMap((cat) => [
                    <option
                      key={`batch-inc-${cat.id}`}
                      value={String(cat.id)}
                      className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
                    >
                      {cat.name}
                    </option>,
                    ...cat.subcategories
                      .filter((sub) => !sub.is_archived)
                      .map((sub) => (
                        <option
                          key={`batch-inc-sub-${sub.id}`}
                          value={String(sub.id)}
                          className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
                        >
                          ↳ {sub.name}
                        </option>
                      )),
                  ])}
                </optgroup>
              )}
            </select>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => setBatchCategoryOpen(false)}
              disabled={batchUpdateMutation.isPending}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={batchUpdateMutation.isPending || !batchCategoryValue}
            >
              {batchUpdateMutation.isPending ? 'Aplicando...' : 'Aplicar categoria'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Modal de confirmação de exclusão em lote */}
      <Dialog
        open={batchDeleteOpen}
        onOpenChange={setBatchDeleteOpen}
        title={`Excluir ${selectedIds.size} ${selectedIds.size === 1 ? 'lançamento' : 'lançamentos'}?`}
        description="Esta ação remove os lançamentos selecionados atomicamente e recalcula saldos e faturas em aberto."
        className="max-w-md"
      >
        <div className="space-y-4">
          {batchDeleteError && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{batchDeleteError}</span>
            </div>
          )}

          <p className="text-sm text-slate-600 dark:text-slate-300">
            Deseja confirmar a exclusão de{' '}
            <strong className="font-semibold text-slate-900 dark:text-slate-100">
              {selectedIds.size}{' '}
              {selectedIds.size === 1 ? 'lançamento' : 'lançamentos'}
            </strong>
            ? Lançamentos em faturas fechadas/pagas ou pagamentos de fatura são
            protegidos contra exclusão em lote.
          </p>

          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setBatchDeleteOpen(false)}
              disabled={batchDeleteMutation.isPending}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={batchDeleteMutation.isPending}
              onClick={() => void handleConfirmBatchDelete()}
            >
              {batchDeleteMutation.isPending
                ? 'Excluindo...'
                : `Excluir ${selectedIds.size}`}
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Modal de confirmação ao excluir lançamento variável */}
      {!isDeletingRecurring && deletingTx && (
        <Dialog
          open={true}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setDeletingTx(null);
          }}
          title="Excluir lançamento"
          description="Esta ação remove o lançamento e atualiza automaticamente o saldo das contas."
          className="max-w-md"
        >
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-800/40">
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                {deletingTx.description}
              </p>
              <p className="mt-1 text-slate-500 dark:text-slate-400">
                {formatISODateBR(deletingTx.date_due)} ·{' '}
                <MoneyValue
                  cents={deletingTx.amount_cents}
                  size="xs"
                  tone="default"
                />
              </p>
            </div>

            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeletingTx(null)}
                disabled={deleteMutation.isPending}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={deleteMutation.isPending}
                onClick={() => void handleConfirmDelete('only_this')}
              >
                {deleteMutation.isPending ? 'Excluindo...' : 'Excluir'}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
