import * as React from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Info,
} from 'lucide-react';

import { formatMoneyMasked, MoneyValue } from '@/components/shared/MoneyValue';
import { useToast } from '@/components/shared/ToastProvider';
import { Button } from '@/components/ui/button';
import { SubCard } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Label, Switch } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useAccounts } from '@/hooks/useAccounts';
import { useCategories } from '@/hooks/useCategories';
import { useAddGoalContribution } from '@/hooks/useGoals';
import { parseBRLToCents } from '@/lib/currency';
import { getTodayISO } from '@/lib/goalUtils';
import { cn } from '@/lib/utils';
import { CategoryIcon } from '@/pages/Categories/CategoryFormDialog';
import { useAppState } from '@/stores/appStore';
import type { CategoryOut } from '@/types/categories';
import { ApiError } from '@/types/common';
import type {
  GoalContributionIn,
  GoalContributionKind,
  GoalOut,
} from '@/types/goals';

const SELECT_CLASS =
  'flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]';

const OPTION_CLASS =
  'bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100';

interface FlatCategoryOption {
  id: number;
  label: string;
}

function flattenCategories(categories: CategoryOut[]): FlatCategoryOption[] {
  const result: FlatCategoryOption[] = [];
  for (const cat of categories) {
    if (cat.is_archived) continue;
    result.push({ id: cat.id, label: cat.name });
    for (const sub of cat.subcategories ?? []) {
      if (sub.is_archived) continue;
      result.push({ id: sub.id, label: `${cat.name} › ${sub.name}` });
    }
  }
  return result;
}

export interface GoalContributionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  goal: GoalOut | null;
  initialKind?: GoalContributionKind;
}

export function GoalContributionDialog({
  open,
  onOpenChange,
  goal,
  initialKind = 'deposit',
}: GoalContributionDialogProps) {
  const { privacyMode } = useAppState();
  const { toast } = useToast();

  const [kind, setKind] = React.useState<GoalContributionKind>(initialKind);
  const [amountStr, setAmountStr] = React.useState('');
  const [contributionDate, setContributionDate] = React.useState(getTodayISO);
  const [notes, setNotes] = React.useState('');
  const [createTransaction, setCreateTransaction] = React.useState(false);
  const [accountId, setAccountId] = React.useState('');
  const [destinationAccountId, setDestinationAccountId] = React.useState('');
  const [categoryId, setCategoryId] = React.useState('');
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const { data: accountsData } = useAccounts({ include_archived: false });
  const accounts = accountsData?.items ?? [];

  const expectedCategoryType = kind === 'deposit' ? 'expense' : 'income';
  const { data: categories = [] } = useCategories({
    type: expectedCategoryType,
    include_archived: false,
  });

  const flatCategories = React.useMemo(
    () => flattenCategories(categories),
    [categories],
  );

  const addContributionMutation = useAddGoalContribution();

  // Inicializa campos do formulário ao abrir o modal
  React.useEffect(() => {
    if (!open || !goal) return;
    setKind(initialKind);
    setAmountStr('');
    setContributionDate(getTodayISO());
    setNotes('');
    setCreateTransaction(false);
    setAccountId('');
    setDestinationAccountId('');
    setCategoryId('');
    setErrorMessage(null);
  }, [open, goal?.id, initialKind]);

  // Pré-seleciona conta origem e conta destino (linked_account_id) assim que as contas estiverem carregadas
  React.useEffect(() => {
    if (!open || !goal || accountId !== '' || accounts.length === 0) return;

    const defaultAcc = accounts.find((a) => a.is_default) ?? accounts[0];
    const linkedId = goal.linked_account_id;

    if (linkedId && accounts.some((a) => a.id === linkedId)) {
      const originAcc =
        defaultAcc.id !== linkedId
          ? defaultAcc
          : accounts.find((a) => a.id !== linkedId) ?? defaultAcc;
      setAccountId(String(originAcc.id));
      setDestinationAccountId(
        originAcc.id !== linkedId ? String(linkedId) : '',
      );
    } else {
      setAccountId(String(defaultAcc.id));
      setDestinationAccountId('');
    }
  }, [open, goal, accountId, accounts]);

  // Limpa categoria ao trocar entre depositar (expense) e resgatar (income)
  const handleKindChange = (nextKind: GoalContributionKind) => {
    setKind(nextKind);
    setCategoryId('');
    setErrorMessage(null);
  };

  // Mantém conta destino diferente da conta origem
  const handleOriginAccountChange = (nextAccountId: string) => {
    setAccountId(nextAccountId);
    if (destinationAccountId && destinationAccountId === nextAccountId) {
      setDestinationAccountId('');
    }
  };

  const parsedAccountId = accountId ? Number.parseInt(accountId, 10) : null;
  const parsedDestinationId = destinationAccountId
    ? Number.parseInt(destinationAccountId, 10)
    : null;
  const isTransfer =
    createTransaction &&
    parsedAccountId !== null &&
    parsedDestinationId !== null &&
    parsedDestinationId !== parsedAccountId;

  const destinationAccountOptions = React.useMemo(
    () => accounts.filter((acc) => String(acc.id) !== accountId),
    [accounts, accountId],
  );

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!goal) return;
    setErrorMessage(null);

    const amountCents = parseBRLToCents(amountStr);
    if (amountCents <= 0) {
      setErrorMessage('Informe um valor maior que zero.');
      return;
    }

    if (kind === 'withdrawal' && amountCents > goal.current_cents) {
      setErrorMessage(
        'O valor do resgate não pode exceder o saldo acumulado do objetivo.',
      );
      return;
    }

    if (!contributionDate) {
      setErrorMessage('Informe a data da movimentação.');
      return;
    }

    if (createTransaction && parsedAccountId === null) {
      setErrorMessage(
        'Selecione a conta bancária para registrar o lançamento.',
      );
      return;
    }

    if (
      createTransaction &&
      parsedDestinationId !== null &&
      parsedDestinationId === parsedAccountId
    ) {
      setErrorMessage(
        'A conta de destino deve ser diferente da conta de origem.',
      );
      return;
    }

    const payload: GoalContributionIn = {
      kind,
      amount_cents: amountCents,
      contribution_date: contributionDate,
      notes: notes.trim(),
      create_transaction: createTransaction,
      account_id: createTransaction ? parsedAccountId : null,
      destination_account_id:
        createTransaction && parsedDestinationId !== null
          ? parsedDestinationId
          : null,
      category_id:
        createTransaction && !isTransfer && categoryId
          ? Number.parseInt(categoryId, 10)
          : null,
    };

    try {
      const previousStatus = goal.status;
      const result = await addContributionMutation.mutateAsync({
        goalId: goal.id,
        payload,
      });

      const justCompleted =
        kind === 'deposit' &&
        previousStatus !== 'completed' &&
        result.goal.status === 'completed';

      if (justCompleted) {
        toast.success(
          '🎉 Objetivo realizado!',
          `Parabéns! Você atingiu 100% da meta "${result.goal.name}".`,
          5000,
        );
      } else if (kind === 'deposit') {
        toast.success(
          'Depósito registrado',
          createTransaction
            ? isTransfer
              ? `Aporte em "${result.goal.name}" e transferência entre contas registrados.`
              : `Aporte em "${result.goal.name}" e despesa efetivada registrados.`
            : `Saldo de "${result.goal.name}" atualizado com sucesso.`,
        );
      } else {
        toast.success(
          'Resgate registrado',
          createTransaction
            ? isTransfer
              ? `Resgate de "${result.goal.name}" e transferência entre contas registrados.`
              : `Resgate de "${result.goal.name}" e receita efetivada registrados.`
            : `Resgate deduzido de "${result.goal.name}".`,
        );
      }

      onOpenChange(false);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Não foi possível registrar a movimentação. Tente novamente.';
      setErrorMessage(msg);
    }
  };

  if (!goal) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={kind === 'deposit' ? 'Depositar no objetivo' : 'Resgatar do objetivo'}
      description="Registre aportes ou resgates e acompanhe o progresso da sua meta."
      className="max-w-lg"
    >
      <form
        onSubmit={handleSubmit}
        className="max-h-[78vh] space-y-4 overflow-y-auto pr-1"
      >
        {/* Resumo do Objetivo */}
        <SubCard className="flex items-center justify-between gap-3 p-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white shadow-xs"
              style={{ backgroundColor: goal.color || '#DF9A26' }}
            >
              <CategoryIcon name={goal.icon} className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                {goal.name}
              </p>
              <p className="flex items-baseline gap-1 text-xs text-[var(--text-secondary)]">
                <span>Acumulado:</span>
                <MoneyValue cents={goal.current_cents} size="xs" />
                <span>de</span>
                <MoneyValue cents={goal.target_cents} size="xs" tone="muted" />
              </p>
            </div>
          </div>
        </SubCard>

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Abas Depositar | Resgatar */}
        <div
          role="tablist"
          aria-label="Tipo de movimentação"
          className="grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-slate-100/80 p-1 dark:bg-slate-800/70"
        >
          <button
            type="button"
            role="tab"
            aria-selected={kind === 'deposit'}
            onClick={() => handleKindChange('deposit')}
            className={cn(
              'flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all cursor-pointer',
              kind === 'deposit'
                ? 'bg-emerald-600 text-white shadow-xs dark:bg-emerald-500 dark:text-slate-950'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
            )}
          >
            <ArrowUpRight className="h-3.5 w-3.5" />
            Depositar
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={kind === 'withdrawal'}
            onClick={() => handleKindChange('withdrawal')}
            className={cn(
              'flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all cursor-pointer',
              kind === 'withdrawal'
                ? 'bg-red-600 text-white shadow-xs dark:bg-red-500 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
            )}
          >
            <ArrowDownLeft className="h-3.5 w-3.5" />
            Resgatar
          </button>
        </div>

        {/* Valor e Data */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="contrib-amount">Valor (R$) *</Label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400 dark:text-slate-500">
                R$
              </span>
              <Input
                id="contrib-amount"
                type="text"
                inputMode="decimal"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder="0,00"
                className="pl-9 tabular-nums"
                required
                autoFocus
              />
            </div>
            {kind === 'withdrawal' && (
              <p className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
                <span>Disponível:</span>
                <MoneyValue cents={goal.current_cents} size="xs" tone="muted" />
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="contrib-date">Data *</Label>
            <Input
              id="contrib-date"
              type="date"
              value={contributionDate}
              onChange={(e) => setContributionDate(e.target.value)}
              className="dark:[color-scheme:dark]"
              required
            />
          </div>
        </div>

        {/* Notas */}
        <div className="space-y-1.5">
          <Label htmlFor="contrib-notes">Notas (opcional)</Label>
          <Input
            id="contrib-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={
              kind === 'deposit'
                ? 'Ex.: Aporte mensal, rendimento, bônus...'
                : 'Ex.: Uso parcial da reserva...'
            }
            maxLength={200}
          />
        </div>

        {/* Integração opcional com Conta / Lançamento */}
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)]/60 p-3.5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <Label
                htmlFor="contrib-create-tx"
                className="cursor-pointer text-xs font-semibold text-slate-800 dark:text-slate-100"
              >
                Registrar também como lançamento/transferência em conta
              </Label>
              <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                Reflete automaticamente esta movimentação no extrato bancário.
              </p>
            </div>
            <Switch
              id="contrib-create-tx"
              checked={createTransaction}
              onCheckedChange={setCreateTransaction}
            />
          </div>

          {createTransaction && (
            <div className="space-y-3 border-t border-[var(--border-hairline)] pt-3">
              {accounts.length === 0 ? (
                <p className="text-xs text-amber-700 dark:text-amber-300">
                  Nenhuma conta ativa encontrada. Cadastre uma conta primeiro
                  para registrar o lançamento.
                </p>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="contrib-account">
                      {isTransfer ? 'Conta origem *' : 'Conta *'}
                    </Label>
                    <select
                      id="contrib-account"
                      value={accountId}
                      onChange={(e) => handleOriginAccountChange(e.target.value)}
                      required={createTransaction}
                      className={SELECT_CLASS}
                    >
                      <option value="" className={OPTION_CLASS}>
                        Selecione uma conta...
                      </option>
                      {accounts.map((acc) => (
                        <option
                          key={acc.id}
                          value={acc.id}
                          className={OPTION_CLASS}
                        >
                          {acc.name} (
                          {formatMoneyMasked(
                            acc.current_balance_cents,
                            privacyMode,
                          )}
                          )
                        </option>
                      ))}
                    </select>
                  </div>

                  {destinationAccountOptions.length > 0 && (
                    <div className="space-y-1.5">
                      <Label htmlFor="contrib-dest-account">
                        Conta destino (opcional — para transferência)
                      </Label>
                      <select
                        id="contrib-dest-account"
                        value={destinationAccountId}
                        onChange={(e) =>
                          setDestinationAccountId(e.target.value)
                        }
                        className={SELECT_CLASS}
                      >
                        <option value="" className={OPTION_CLASS}>
                          Não transferir (lançamento simples na conta)
                        </option>
                        {destinationAccountOptions.map((acc) => (
                          <option
                            key={acc.id}
                            value={acc.id}
                            className={OPTION_CLASS}
                          >
                            {acc.name}
                            {goal.linked_account_id === acc.id
                              ? ' (vinculada ao objetivo)'
                              : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Nota clara do efeito no extrato */}
                  <div className="flex items-start gap-2 rounded-lg border border-blue-200/80 bg-blue-50/70 px-3 py-2 text-[11px] text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300">
                    {isTransfer ? (
                      <ArrowLeftRight className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>
                      {isTransfer
                        ? 'Criará uma transferência entre contas efetivada.'
                        : kind === 'deposit'
                          ? 'Criará uma despesa efetivada na conta selecionada.'
                          : 'Criará uma receita efetivada na conta selecionada.'}
                    </span>
                  </div>

                  {/* Categoria opcional quando NÃO for transferência */}
                  {!isTransfer && (
                    <div className="space-y-1.5">
                      <Label htmlFor="contrib-category">
                        Categoria (opcional —{' '}
                        {kind === 'deposit' ? 'despesa' : 'receita'})
                      </Label>
                      <select
                        id="contrib-category"
                        value={categoryId}
                        onChange={(e) => setCategoryId(e.target.value)}
                        className={SELECT_CLASS}
                      >
                        <option value="" className={OPTION_CLASS}>
                          Sem categoria
                        </option>
                        {flatCategories.map((cat) => (
                          <option
                            key={cat.id}
                            value={cat.id}
                            className={OPTION_CLASS}
                          >
                            {cat.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Rodapé */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={addContributionMutation.isPending}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            disabled={
              addContributionMutation.isPending ||
              (createTransaction && accounts.length === 0)
            }
            className={
              kind === 'deposit'
                ? 'bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400'
                : 'bg-red-600 text-white hover:bg-red-700'
            }
          >
            {addContributionMutation.isPending
              ? 'Registrando...'
              : kind === 'deposit'
                ? 'Confirmar depósito'
                : 'Confirmar resgate'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
