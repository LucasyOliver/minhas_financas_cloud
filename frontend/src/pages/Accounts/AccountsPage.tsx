import * as React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  Clock,
  DollarSign,
  FileText,
  Landmark,
  MinusCircle,
  Pencil,
  Plus,
  PlusCircle,
  Scale,
  X,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label, Switch } from '@/components/ui/form-controls';
import { useAccounts, useArchiveAccount } from '@/hooks/useAccounts';
import { formatCentsToBRL, MONTH_NAMES_PT } from '@/lib/currency';
import { cn } from '@/lib/utils';
import {
  AccountFormDialog,
  AccountIcon,
  ACCOUNT_TYPE_LABELS,
} from '@/pages/Accounts/AccountFormDialog';
import { AdjustBalanceDialog } from '@/pages/Accounts/AdjustBalanceDialog';
import { useAppState } from '@/stores/appStore';
import type { AccountSummaryOut } from '@/types/accounts';
import { ApiError } from '@/types/common';

function getSignedColorClass(cents: number): string {
  if (cents > 0) return 'text-emerald-600 dark:text-emerald-400';
  if (cents < 0) return 'text-red-600 dark:text-red-400';
  return 'text-slate-500 dark:text-slate-400';
}

function getPositiveFlowColorClass(cents: number): string {
  if (cents > 0) return 'text-emerald-600 dark:text-emerald-400';
  if (cents < 0) return 'text-red-600 dark:text-red-400';
  return 'text-slate-500 dark:text-slate-400';
}

function getOutflowColorClass(cents: number): string {
  if (cents > 0) return 'text-red-600 dark:text-red-400';
  return 'text-slate-500 dark:text-slate-400';
}

export function AccountsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { year, month, searchQuery, setSearchQuery } = useAppState();
  const [showArchived, setShowArchived] = React.useState(false);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editingAccount, setEditingAccount] = React.useState<AccountSummaryOut | null>(null);
  const [adjustingAccount, setAdjustingAccount] = React.useState<AccountSummaryOut | null>(null);
  const [detailsOpen, setDetailsOpen] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);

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
    } catch (err) {
      if (err instanceof ApiError) {
        setActionError(err.message);
      } else {
        setActionError('Não foi possível alterar o status da conta.');
      }
    }
  };

  const monthLabel = `${MONTH_NAMES_PT[month - 1] ?? ''} de ${year}`;

  return (
    <div className="flex min-h-full flex-col gap-4">
      {/* Cabeçalho e controles */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Contas
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Visão mensal de saldos e movimentações — {monthLabel}
            {data ? ` · ${items.length} ${items.length === 1 ? 'conta' : 'contas'}` : ''}
          </p>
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

          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 dark:border-slate-800 dark:bg-slate-900">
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

          <Button onClick={handleCreate}>
            <Plus className="h-4 w-4" />
            Nova conta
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

      {/* Tabela principal estilo desktop4.png */}
      <div className="flex-1 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
        {isError ? (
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
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] border-collapse text-sm">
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
                        <div className="ml-auto h-4 w-12 rounded bg-slate-100 dark:bg-slate-800/70" />
                      </td>
                    </tr>
                  ))
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-6 py-16 text-center">
                      <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
                        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-slate-800">
                          <Landmark className="h-5 w-5" />
                        </div>
                        <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                          {trimmedSearch
                            ? 'Nenhuma conta encontrada para a busca'
                            : 'Nenhuma conta cadastrada neste perfil'}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {trimmedSearch
                            ? 'Tente outro termo ou limpe o filtro de pesquisa.'
                            : 'Crie sua primeira conta bancária ou carteira para começar a controlar saldos.'}
                        </p>
                        {!trimmedSearch && (
                          <Button size="sm" className="mt-2" onClick={handleCreate}>
                            <Plus className="h-3.5 w-3.5" />
                            Criar primeira conta
                          </Button>
                        )}
                      </div>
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
                          <div
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white shadow-xs"
                            style={{ backgroundColor: account.color || '#2563EB' }}
                            title={ACCOUNT_TYPE_LABELS[account.account_type]}
                          >
                            <AccountIcon name={account.icon} className="h-4 w-4" />
                          </div>

                          <div className="flex min-w-0 items-center gap-2">
                            <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                              {account.name}
                            </span>

                            {account.is_default && (
                              <span
                                className="inline-block h-2 w-2 shrink-0 rounded-full bg-emerald-500 ring-2 ring-emerald-500/20"
                                title="Conta padrão"
                                aria-label="Conta padrão"
                              />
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
                      <td
                        className={cn(
                          'px-4 py-3.5 text-right tabular-nums',
                          getSignedColorClass(account.opening_balance_cents),
                        )}
                      >
                        {formatCentsToBRL(account.opening_balance_cents)}
                      </td>

                      {/* Receitas */}
                      <td
                        className={cn(
                          'px-4 py-3.5 text-right tabular-nums',
                          getPositiveFlowColorClass(account.income_cents),
                        )}
                      >
                        {formatCentsToBRL(account.income_cents)}
                      </td>

                      {/* Despesas */}
                      <td
                        className={cn(
                          'px-4 py-3.5 text-right tabular-nums',
                          getOutflowColorClass(account.expense_cents),
                        )}
                      >
                        {formatCentsToBRL(account.expense_cents)}
                      </td>

                      {/* Transf. cred. */}
                      <td
                        className={cn(
                          'px-4 py-3.5 text-right tabular-nums',
                          getPositiveFlowColorClass(account.transfer_in_cents),
                        )}
                      >
                        {formatCentsToBRL(account.transfer_in_cents)}
                      </td>

                      {/* Transf. deb. */}
                      <td
                        className={cn(
                          'px-4 py-3.5 text-right tabular-nums',
                          getOutflowColorClass(account.transfer_out_cents),
                        )}
                      >
                        {formatCentsToBRL(account.transfer_out_cents)}
                      </td>

                      {/* Saldo */}
                      <td
                        className={cn(
                          'px-4 py-3.5 text-right font-semibold tabular-nums',
                          account.current_balance_cents === 0
                            ? 'text-slate-900 dark:text-slate-100'
                            : getSignedColorClass(account.current_balance_cents),
                        )}
                      >
                        {formatCentsToBRL(account.current_balance_cents)}
                      </td>

                      {/* Previsto */}
                      <td
                        className={cn(
                          'px-4 py-3.5 text-right tabular-nums',
                          getSignedColorClass(account.projected_balance_cents),
                        )}
                      >
                        {formatCentsToBRL(account.projected_balance_cents)}
                      </td>

                      {/* Ações */}
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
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
                            onClick={() => handleToggleArchive(account)}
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
        )}
      </div>

      {/* Barra flutuante fixa no rodapé (desktop4.png) */}
      <div className="sticky bottom-0 z-20 mt-auto flex justify-end pt-2 pointer-events-none">
        <div className="pointer-events-auto relative flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl border border-slate-200/90 bg-white/95 px-5 py-3 shadow-lg backdrop-blur-md dark:border-slate-700/80 dark:bg-slate-900/95">
          {detailsOpen && (
            <div className="absolute right-0 bottom-full mb-2 w-72 rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-xl dark:border-slate-700 dark:bg-slate-900">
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
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    Saldo geral (incluídas)
                  </span>
                  <span className={cn('font-semibold tabular-nums', getSignedColorClass(totals.current_balance_cents))}>
                    {formatCentsToBRL(totals.current_balance_cents)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    Todas as contas listadas
                  </span>
                  <span className={cn('font-semibold tabular-nums', getSignedColorClass(totals.all_accounts_balance_cents))}>
                    {formatCentsToBRL(totals.all_accounts_balance_cents)}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-slate-100 pt-1.5 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">
                    Diferença (fora do saldo)
                  </span>
                  <span className="font-medium tabular-nums text-slate-700 dark:text-slate-300">
                    {formatCentsToBRL(
                      totals.all_accounts_balance_cents - totals.current_balance_cents,
                    )}
                  </span>
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center gap-1.5 text-xs">
            <PlusCircle className="h-4 w-4 text-emerald-500" />
            <span className="text-slate-500 dark:text-slate-400">Efetivadas:</span>
            <span className="font-semibold tabular-nums text-slate-800 dark:text-slate-100">
              {formatCentsToBRL(totals.income_effective_cents)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <MinusCircle className="h-4 w-4 text-red-500" />
            <span className="text-slate-500 dark:text-slate-400">Efetivadas:</span>
            <span className="font-semibold tabular-nums text-slate-800 dark:text-slate-100">
              {formatCentsToBRL(totals.expense_effective_cents)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <span className="flex h-4 w-4 items-center justify-center rounded-full bg-blue-100 text-blue-600 dark:bg-blue-950 dark:text-blue-400">
              <DollarSign className="h-3 w-3" />
            </span>
            <span className="text-slate-500 dark:text-slate-400">Saldo:</span>
            <span
              className={cn(
                'font-semibold tabular-nums',
                getSignedColorClass(totals.current_balance_cents),
              )}
            >
              {formatCentsToBRL(totals.current_balance_cents)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <Clock className="h-4 w-4 text-blue-500" />
            <span className="text-slate-500 dark:text-slate-400">Previsto:</span>
            <span
              className={cn(
                'font-semibold tabular-nums',
                totals.projected_balance_cents === 0
                  ? 'text-slate-700 dark:text-slate-200'
                  : getSignedColorClass(totals.projected_balance_cents),
              )}
            >
              {formatCentsToBRL(totals.projected_balance_cents)}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setDetailsOpen((prev) => !prev)}
            className="ml-1 text-xs font-medium text-blue-600 hover:text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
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
