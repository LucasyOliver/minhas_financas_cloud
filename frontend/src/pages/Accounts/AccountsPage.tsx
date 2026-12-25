import * as React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  ArrowLeftRight,
  ArrowUpDown,
  Clock,
  DollarSign,
  FileText,
  Landmark,
  LayoutGrid,
  MinusCircle,
  Pencil,
  Plus,
  PlusCircle,
  Scale,
  Table2,
  X,
} from 'lucide-react';

import { EmptyState } from '@/components/shared/EmptyState';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { PageHeaderAccent } from '@/components/shared/PageHeaderAccent';
import { useToast } from '@/components/shared/ToastProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, SubCard } from '@/components/ui/card';
import { Label, Switch } from '@/components/ui/form-controls';
import { useAccounts, useArchiveAccount } from '@/hooks/useAccounts';
import { MONTH_NAMES_PT } from '@/lib/currency';
import { getDomainTheme } from '@/lib/domainTheme';
import { InstitutionBadge } from '@/lib/institutionLogos';
import { cn } from '@/lib/utils';
import {
  AccountFormDialog,
  ACCOUNT_TYPE_LABELS,
} from '@/pages/Accounts/AccountFormDialog';
import { AccountReorderDialog } from '@/pages/Accounts/AccountReorderDialog';
import { AdjustBalanceDialog } from '@/pages/Accounts/AdjustBalanceDialog';
import { useAppState } from '@/stores/appStore';
import type { AccountSummaryOut } from '@/types/accounts';
import { ApiError } from '@/types/common';

type AccountsViewMode = 'table' | 'cards';

const ACCOUNTS_VIEW_MODE_STORAGE_KEY = 'mf_accounts_view_mode';

function readStoredViewMode(): AccountsViewMode {
  try {
    const saved = window.localStorage.getItem(ACCOUNTS_VIEW_MODE_STORAGE_KEY);
    return saved === 'cards' ? 'cards' : 'table';
  } catch {
    return 'table';
  }
}

export function AccountsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { toast } = useToast();
  const {
    year,
    month,
    searchQuery,
    setSearchQuery,
    openTransactionDrawer,
  } = useAppState();
  const theme = getDomainTheme('accounts');
  const [showArchived, setShowArchived] = React.useState(false);
  const [viewMode, setViewMode] = React.useState<AccountsViewMode>(() =>
    readStoredViewMode(),
  );
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [reorderOpen, setReorderOpen] = React.useState(false);
  const [editingAccount, setEditingAccount] = React.useState<AccountSummaryOut | null>(null);
  const [adjustingAccount, setAdjustingAccount] = React.useState<AccountSummaryOut | null>(null);
  const [detailsOpen, setDetailsOpen] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);

  React.useEffect(() => {
    try {
      window.localStorage.setItem(ACCOUNTS_VIEW_MODE_STORAGE_KEY, viewMode);
    } catch {
      // Ignore storage write failures
    }
  }, [viewMode]);

  React.useEffect(() => {
    const params = new URLSearchParams(location.search);
    const state = location.state as { openCreate?: boolean } | null;
    if (params.get('new') === '1' || state?.openCreate) {
      setEditingAccount(null);
      setDialogOpen(true);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.pathname, location.search, location.state, navigate]);

  const trimmedSearch = searchQuery.trim();
  const { data, isLoading, isError, error, refetch } = useAccounts({
    year,
    month,
    search: trimmedSearch || undefined,
    include_archived: showArchived,
  });

  const archiveMutation = useArchiveAccount();

  const items = data?.items ?? [];
  const activeAccounts = React.useMemo(
    () => items.filter((account) => !account.is_archived),
    [items],
  );
  const totals = data?.totals ?? {
    income_effective_cents: 0,
    expense_effective_cents: 0,
    current_balance_cents: 0,
    projected_balance_cents: 0,
    all_accounts_balance_cents: 0,
  };

  const handleCreate = () => {
    setActionError(null);
    setEditingAccount(null);
    setDialogOpen(true);
  };

  const handleEdit = (account: AccountSummaryOut) => {
    setActionError(null);
    setEditingAccount(account);
    setDialogOpen(true);
  };

  const handleToggleArchive = async (account: AccountSummaryOut) => {
    setActionError(null);
    try {
      await archiveMutation.mutateAsync(account.id);
      toast.success(
        account.is_archived
          ? `Conta "${account.name}" restaurada.`
          : `Conta "${account.name}" arquivada.`,
      );
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Não foi possível alterar o status da conta.';
      setActionError(msg);
      toast.error('Erro ao atualizar conta', msg);
    }
  };

  const monthLabel = `${MONTH_NAMES_PT[month - 1] ?? ''} de ${year}`;
  const offBalanceCents =
    totals.all_accounts_balance_cents - totals.current_balance_cents;
  const hasOffBalance =
    offBalanceCents !== 0 || items.some((account) => !account.include_in_balance);

  return (
    <div className="flex min-h-full flex-col gap-4">
      {/* Cabeçalho e controles */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-stretch gap-3">
          <PageHeaderAccent domain="accounts" />
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Contas
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Visão mensal de saldos e movimentações — {monthLabel}
              {data ? ` · ${items.length} ${items.length === 1 ? 'conta' : 'contas'}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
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

          <div className="inline-flex items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-pressed={viewMode === 'table'}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                viewMode === 'table'
                  ? theme.pillActive
                  : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200',
              )}
            >
              <Table2 className="h-3.5 w-3.5" />
              Tabela
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              aria-pressed={viewMode === 'cards'}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                viewMode === 'cards'
                  ? theme.pillActive
                  : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200',
              )}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Cards
            </button>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3 py-1.5">
            <Switch
              id="toggle-archived-accounts"
              checked={showArchived}
              onCheckedChange={setShowArchived}
            />
            <Label
              htmlFor="toggle-archived-accounts"
              className="cursor-pointer select-none text-xs text-slate-600 dark:text-slate-300"
            >
              Mostrar arquivadas
            </Label>
          </div>

          {activeAccounts.length >= 2 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={Boolean(trimmedSearch)}
              title={
                trimmedSearch
                  ? 'Limpe a busca para configurar a ordem de todas as contas'
                  : 'Configurar ordem de exibição das contas'
              }
              onClick={() => setReorderOpen(true)}
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
              Configurar ordem
            </Button>
          )}

          <Button onClick={handleCreate} className={theme.cta}>
            <Plus className="h-4 w-4" />
            Nova conta
          </Button>
        </div>
      </div>

      {/* KPIs de resumo de saldos */}
      {!isError && (isLoading || items.length > 0) && (
        <Card className="p-3.5">
          {isLoading ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 3 }).map((_, idx) => (
                <SubCard key={idx} className="animate-pulse space-y-2">
                  <div className="h-3 w-24 rounded bg-slate-200 dark:bg-slate-700" />
                  <div className="h-6 w-32 rounded bg-slate-200 dark:bg-slate-700" />
                </SubCard>
              ))}
            </div>
          ) : (
            <div
              className={cn(
                'grid grid-cols-1 gap-3 sm:grid-cols-2',
                hasOffBalance ? 'lg:grid-cols-4' : 'lg:grid-cols-3',
              )}
            >
              <SubCard className="flex flex-col justify-between gap-1">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Saldo atual
                </span>
                <MoneyValue
                  cents={totals.current_balance_cents}
                  tone="auto"
                  size="lg"
                />
                <span className="text-[11px] text-[var(--text-secondary)]">
                  Contas incluídas no saldo geral
                </span>
              </SubCard>

              <SubCard className="flex flex-col justify-between gap-1">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Saldo previsto
                </span>
                <MoneyValue
                  cents={totals.projected_balance_cents}
                  tone="auto"
                  size="lg"
                />
                <span className="text-[11px] text-[var(--text-secondary)]">
                  Projeção ao final de {monthLabel}
                </span>
              </SubCard>

              <SubCard className="flex flex-col justify-between gap-1">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Efetivadas no mês
                </span>
                <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                  <span className="inline-flex items-center gap-1.5">
                    <PlusCircle className="h-3.5 w-3.5 text-emerald-500" />
                    <MoneyValue
                      cents={totals.income_effective_cents}
                      tone="income"
                      size="sm"
                    />
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <MinusCircle className="h-3.5 w-3.5 text-red-500" />
                    <MoneyValue
                      cents={totals.expense_effective_cents}
                      tone="expense"
                      size="sm"
                    />
                  </span>
                </div>
                <span className="text-[11px] text-[var(--text-secondary)]">
                  Receitas e despesas efetivadas
                </span>
              </SubCard>

              {hasOffBalance && (
                <SubCard className="flex flex-col justify-between gap-1">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">
                    Saldo fora do geral
                  </span>
                  <MoneyValue
                    cents={offBalanceCents}
                    tone="muted"
                    size="lg"
                  />
                  <span className="text-[11px] text-[var(--text-secondary)]">
                    Todas listadas:{' '}
                    <MoneyValue
                      cents={totals.all_accounts_balance_cents}
                      tone="muted"
                      size="xs"
                      className="text-[11px]"
                    />
                  </span>
                </SubCard>
              )}
            </div>
          )}
        </Card>
      )}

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

      {/* Tabela principal ou Grade de Cards */}
      {isError ? (
        <Card className="flex-1 overflow-hidden">
          <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
            <AlertCircle className="h-8 w-8 text-red-500" />
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Erro ao carregar contas
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {error instanceof Error ? error.message : 'Verifique a conexão com o servidor local.'}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              Tentar novamente
            </Button>
          </div>
        </Card>
      ) : viewMode === 'cards' ? (
        isLoading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <Card key={idx} className="animate-pulse space-y-4 p-4">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-full bg-slate-200 dark:bg-slate-800" />
                  <div className="space-y-1.5">
                    <div className="h-4 w-28 rounded bg-slate-200 dark:bg-slate-800" />
                    <div className="h-3 w-20 rounded bg-slate-100 dark:bg-slate-800/70" />
                  </div>
                </div>
                <div className="h-20 rounded-xl bg-slate-100 dark:bg-slate-800/70" />
                <div className="flex gap-2">
                  <div className="h-8 flex-1 rounded-lg bg-slate-100 dark:bg-slate-800/70" />
                  <div className="h-8 flex-1 rounded-lg bg-slate-100 dark:bg-slate-800/70" />
                </div>
              </Card>
            ))}
          </div>
        ) : items.length === 0 ? (
          <Card className="flex-1 overflow-hidden">
            <EmptyState
              domain="accounts"
              icon={<Landmark className="h-5 w-5" />}
              title={
                trimmedSearch
                  ? 'Nenhuma conta encontrada para a busca'
                  : 'Nenhuma conta cadastrada neste perfil'
              }
              description={
                trimmedSearch
                  ? 'Tente outro termo ou limpe o filtro de pesquisa.'
                  : 'Crie sua primeira conta bancária ou carteira para começar a controlar saldos.'
              }
              actionLabel={trimmedSearch ? 'Limpar busca' : '+ Nova conta'}
              onAction={
                trimmedSearch ? () => setSearchQuery('') : handleCreate
              }
            />
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {items.map((account) => (
              <Card
                key={account.id}
                className={cn(
                  'flex flex-col justify-between gap-4 p-4 transition-colors hover:border-slate-300 dark:hover:border-slate-700',
                  account.is_archived && 'opacity-65',
                )}
              >
                {/* Topo do card */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <InstitutionBadge
                      institution={account.institution}
                      name={account.name}
                      icon={account.icon}
                      color={account.color}
                      size="md"
                      title={ACCOUNT_TYPE_LABELS[account.account_type]}
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {account.name}
                      </p>
                      <p className="truncate text-xs text-[var(--text-secondary)]">
                        {account.institution
                          ? `${account.institution} · ${ACCOUNT_TYPE_LABELS[account.account_type]}`
                          : ACCOUNT_TYPE_LABELS[account.account_type]}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => navigate(`/transactions?account_id=${account.id}`)}
                      title="Ver extrato"
                      aria-label={`Ver extrato de ${account.name}`}
                    >
                      <FileText className="h-3.5 w-3.5" />
                    </Button>
                    {!account.is_archived && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setAdjustingAccount(account)}
                        title="Ajustar saldo"
                        aria-label={`Ajustar saldo de ${account.name}`}
                      >
                        <Scale className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => handleEdit(account)}
                      title="Editar conta"
                      aria-label={`Editar ${account.name}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => void handleToggleArchive(account)}
                      disabled={archiveMutation.isPending}
                      title={account.is_archived ? 'Restaurar conta' : 'Arquivar conta'}
                      aria-label={
                        account.is_archived
                          ? `Restaurar ${account.name}`
                          : `Arquivar ${account.name}`
                      }
                    >
                      {account.is_archived ? (
                        <ArchiveRestore className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Archive className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                </div>

                {/* Badges de flags */}
                {(account.is_default || !account.include_in_balance || account.is_archived) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {account.is_default && (
                      <Badge variant="success" className="text-[10px]">
                        Padrão
                      </Badge>
                    )}
                    {!account.include_in_balance && (
                      <Badge
                        variant="outline"
                        className="text-[10px] font-normal text-slate-500 dark:text-slate-400"
                      >
                        Fora do saldo
                      </Badge>
                    )}
                    {account.is_archived && (
                      <Badge variant="secondary" className="text-[10px]">
                        Arquivada
                      </Badge>
                    )}
                  </div>
                )}

                {/* Saldos e movimentações */}
                <SubCard className="space-y-2.5 p-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                        Saldo atual
                      </span>
                      <MoneyValue
                        cents={account.current_balance_cents}
                        size="md"
                        tone={
                          account.current_balance_cents === 0 ? 'default' : 'auto'
                        }
                      />
                    </div>
                    <div className="text-right">
                      <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                        Previsto
                      </span>
                      <MoneyValue
                        cents={account.projected_balance_cents}
                        size="sm"
                        tone={
                          account.projected_balance_cents === 0 ? 'muted' : 'auto'
                        }
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 border-t border-[var(--border-hairline)] pt-2 text-xs">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] text-[var(--text-secondary)]">
                        Receitas
                      </span>
                      <MoneyValue
                        cents={account.income_cents}
                        size="xs"
                        tone={account.income_cents === 0 ? 'muted' : 'income'}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] text-[var(--text-secondary)]">
                        Despesas
                      </span>
                      <MoneyValue
                        cents={account.expense_cents}
                        size="xs"
                        tone={account.expense_cents > 0 ? 'expense' : 'muted'}
                      />
                    </div>
                  </div>
                </SubCard>

                {/* Ações rápidas */}
                {!account.is_archived && (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="flex-1 text-xs"
                      onClick={() =>
                        openTransactionDrawer({
                          type: 'expense',
                          accountId: account.id,
                        })
                      }
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Lançar
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="flex-1 text-xs"
                      onClick={() =>
                        openTransactionDrawer({
                          type: 'transfer',
                          accountId: account.id,
                        })
                      }
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" />
                      Transferir
                    </Button>
                  </div>
                )}
              </Card>
            ))}
          </div>
        )
      ) : (
        <Card className="flex-1 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1120px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400">
                  <th className="px-5 py-3.5 text-left font-medium">Descrição</th>
                  <th className="px-4 py-3.5 text-right font-medium">Saldo inicial</th>
                  <th className="px-4 py-3.5 text-right font-medium">Receitas</th>
                  <th className="px-4 py-3.5 text-right font-medium">Despesas</th>
                  <th className="px-4 py-3.5 text-right font-medium">Transf. cred.</th>
                  <th className="px-4 py-3.5 text-right font-medium">Transf. deb.</th>
                  <th className="px-4 py-3.5 text-right font-medium">Saldo</th>
                  <th className="px-4 py-3.5 text-right font-medium">Previsto</th>
                  <th className="px-5 py-3.5 text-right font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {isLoading ? (
                  Array.from({ length: 5 }).map((_, idx) => (
                    <tr key={idx} className="animate-pulse">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <div className="h-8 w-8 rounded-full bg-slate-200 dark:bg-slate-800" />
                          <div className="h-4 w-32 rounded bg-slate-200 dark:bg-slate-800" />
                        </div>
                      </td>
                      {Array.from({ length: 7 }).map((__, colIdx) => (
                        <td key={colIdx} className="px-4 py-3.5 text-right">
                          <div className="ml-auto h-4 w-20 rounded bg-slate-100 dark:bg-slate-800/70" />
                        </td>
                      ))}
                      <td className="px-5 py-3.5 text-right">
                        <div className="ml-auto h-4 w-24 rounded bg-slate-100 dark:bg-slate-800/70" />
                      </td>
                    </tr>
                  ))
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-0">
                      <EmptyState
                        domain="accounts"
                        icon={<Landmark className="h-5 w-5" />}
                        title={
                          trimmedSearch
                            ? 'Nenhuma conta encontrada para a busca'
                            : 'Nenhuma conta cadastrada neste perfil'
                        }
                        description={
                          trimmedSearch
                            ? 'Tente outro termo ou limpe o filtro de pesquisa.'
                            : 'Crie sua primeira conta bancária ou carteira para começar a controlar saldos.'
                        }
                        actionLabel={
                          trimmedSearch ? 'Limpar busca' : '+ Nova conta'
                        }
                        onAction={
                          trimmedSearch
                            ? () => setSearchQuery('')
                            : handleCreate
                        }
                      />
                    </td>
                  </tr>
                ) : (
                  items.map((account) => (
                    <tr
                      key={account.id}
                      className={cn(
                        'group transition-colors hover:bg-slate-50/90 dark:hover:bg-slate-800/40',
                        account.is_archived && 'opacity-60',
                      )}
                    >
                      {/* Descrição */}
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <InstitutionBadge
                            institution={account.institution}
                            name={account.name}
                            icon={account.icon}
                            color={account.color}
                            size="sm"
                            title={ACCOUNT_TYPE_LABELS[account.account_type]}
                          />

                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                              {account.name}
                            </span>

                            {account.is_default && (
                              <Badge
                                variant="success"
                                className="shrink-0 text-[10px]"
                              >
                                Padrão
                              </Badge>
                            )}

                            {!account.include_in_balance && (
                              <Badge
                                variant="outline"
                                className="shrink-0 text-[10px] font-normal text-slate-500 dark:text-slate-400"
                              >
                                Fora do saldo
                              </Badge>
                            )}

                            {account.is_archived && (
                              <Badge variant="secondary" className="shrink-0 text-[10px]">
                                Arquivada
                              </Badge>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Saldo inicial */}
                      <td className="px-4 py-3.5 text-right">
                        <MoneyValue
                          cents={account.opening_balance_cents}
                          size="sm"
                          tone={
                            account.opening_balance_cents === 0
                              ? 'muted'
                              : 'auto'
                          }
                        />
                      </td>

                      {/* Receitas */}
                      <td className="px-4 py-3.5 text-right">
                        <MoneyValue
                          cents={account.income_cents}
                          size="sm"
                          tone={
                            account.income_cents === 0 ? 'muted' : 'auto'
                          }
                        />
                      </td>

                      {/* Despesas */}
                      <td className="px-4 py-3.5 text-right">
                        <MoneyValue
                          cents={account.expense_cents}
                          size="sm"
                          tone={
                            account.expense_cents > 0 ? 'expense' : 'muted'
                          }
                        />
                      </td>

                      {/* Transf. cred. */}
                      <td className="px-4 py-3.5 text-right">
                        <MoneyValue
                          cents={account.transfer_in_cents}
                          size="sm"
                          tone={
                            account.transfer_in_cents === 0 ? 'muted' : 'auto'
                          }
                        />
                      </td>

                      {/* Transf. deb. */}
                      <td className="px-4 py-3.5 text-right">
                        <MoneyValue
                          cents={account.transfer_out_cents}
                          size="sm"
                          tone={
                            account.transfer_out_cents > 0
                              ? 'expense'
                              : 'muted'
                          }
                        />
                      </td>

                      {/* Saldo */}
                      <td className="px-4 py-3.5 text-right">
                        <MoneyValue
                          cents={account.current_balance_cents}
                          size="sm"
                          tone={
                            account.current_balance_cents === 0
                              ? 'default'
                              : 'auto'
                          }
                        />
                      </td>

                      {/* Previsto */}
                      <td className="px-4 py-3.5 text-right">
                        <MoneyValue
                          cents={account.projected_balance_cents}
                          size="sm"
                          tone={
                            account.projected_balance_cents === 0
                              ? 'muted'
                              : 'auto'
                          }
                        />
                      </td>

                      {/* Ações */}
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          {!account.is_archived && (
                            <>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-xs text-blue-600 hover:bg-blue-50 hover:text-blue-700 dark:text-blue-400 dark:hover:bg-blue-950/40"
                                onClick={() =>
                                  openTransactionDrawer({
                                    type: 'expense',
                                    accountId: account.id,
                                  })
                                }
                                title={`Novo lançamento em ${account.name}`}
                              >
                                <Plus className="h-3 w-3" />
                                Lançar
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-xs text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100"
                                onClick={() =>
                                  openTransactionDrawer({
                                    type: 'transfer',
                                    accountId: account.id,
                                  })
                                }
                                title={`Transferir a partir de ${account.name}`}
                              >
                                <ArrowLeftRight className="h-3 w-3" />
                                Transferir
                              </Button>
                            </>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => navigate(`/transactions?account_id=${account.id}`)}
                            title="Ver extrato"
                            aria-label={`Ver extrato de ${account.name}`}
                          >
                            <FileText className="h-3.5 w-3.5" />
                          </Button>
                          {!account.is_archived && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => setAdjustingAccount(account)}
                              title="Ajustar saldo"
                              aria-label={`Ajustar saldo de ${account.name}`}
                            >
                              <Scale className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => handleEdit(account)}
                            title="Editar conta"
                            aria-label={`Editar ${account.name}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => void handleToggleArchive(account)}
                            disabled={archiveMutation.isPending}
                            title={account.is_archived ? 'Restaurar conta' : 'Arquivar conta'}
                            aria-label={
                              account.is_archived
                                ? `Restaurar ${account.name}`
                                : `Arquivar ${account.name}`
                            }
                          >
                            {account.is_archived ? (
                              <ArchiveRestore className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <Archive className="h-3.5 w-3.5" />
                            )}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Barra flutuante fixa no rodapé */}
      <div className="sticky bottom-0 z-20 mt-auto flex justify-end pt-2 pointer-events-none">
        <div className="pointer-events-auto relative flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-card)]/95 px-5 py-3 shadow-lg backdrop-blur-md">
          {detailsOpen && (
            <div className="absolute right-0 bottom-full mb-2 w-72 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] p-3.5 text-xs shadow-xl">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  Detalhamento de saldos
                </span>
                <button
                  type="button"
                  onClick={() => setDetailsOpen(false)}
                  className="text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <SubCard className="space-y-1.5 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">
                    Saldo geral (incluídas)
                  </span>
                  <MoneyValue
                    cents={totals.current_balance_cents}
                    size="xs"
                    tone="auto"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">
                    Todas as contas listadas
                  </span>
                  <MoneyValue
                    cents={totals.all_accounts_balance_cents}
                    size="xs"
                    tone="auto"
                  />
                </div>
                <div className="flex items-center justify-between border-t border-[var(--border-hairline)] pt-1.5">
                  <span className="text-[var(--text-secondary)]">
                    Diferença (fora do saldo)
                  </span>
                  <MoneyValue
                    cents={offBalanceCents}
                    size="xs"
                    tone="muted"
                  />
                </div>
              </SubCard>
            </div>
          )}

          <div className="flex items-center gap-1.5 text-xs">
            <PlusCircle className="h-4 w-4 text-emerald-500" />
            <span className="text-[var(--text-secondary)]">Efetivadas:</span>
            <MoneyValue
              cents={totals.income_effective_cents}
              size="xs"
              tone="default"
            />
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <MinusCircle className="h-4 w-4 text-red-500" />
            <span className="text-[var(--text-secondary)]">Efetivadas:</span>
            <MoneyValue
              cents={totals.expense_effective_cents}
              size="xs"
              tone="default"
            />
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <span className={cn('flex h-4 w-4 items-center justify-center rounded-full', theme.badge)}>
              <DollarSign className="h-3 w-3" />
            </span>
            <span className="text-[var(--text-secondary)]">Saldo:</span>
            <MoneyValue
              cents={totals.current_balance_cents}
              size="xs"
              tone="auto"
            />
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <Clock className="h-4 w-4 text-blue-500" />
            <span className="text-[var(--text-secondary)]">Previsto:</span>
            <MoneyValue
              cents={totals.projected_balance_cents}
              size="xs"
              tone={totals.projected_balance_cents === 0 ? 'default' : 'auto'}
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

      <AccountFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        account={editingAccount}
      />

      <AccountReorderDialog
        open={reorderOpen}
        onOpenChange={setReorderOpen}
        accounts={activeAccounts}
        year={year}
        month={month}
        includeArchived={showArchived}
      />

      <AdjustBalanceDialog
        account={adjustingAccount}
        open={adjustingAccount !== null}
        onOpenChange={(open) => {
          if (!open) setAdjustingAccount(null);
        }}
      />
    </div>
  );
}
