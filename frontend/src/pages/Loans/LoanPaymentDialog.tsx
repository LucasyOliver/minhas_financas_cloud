import * as React from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCheck,
  Info,
} from 'lucide-react';

import { formatMoneyMasked, MoneyValue } from '@/components/shared/MoneyValue';
import { useToast } from '@/components/shared/ToastProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SubCard } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Label, Switch } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useAccounts } from '@/hooks/useAccounts';
import { useCategories } from '@/hooks/useCategories';
import { useAddLoanPayment } from '@/hooks/useLoans';
import { centsToInputString, parseBRLToCents } from '@/lib/currency';
import { getTodayISO } from '@/lib/goalUtils';
import { useAppState } from '@/stores/appStore';
import type { CategoryOut } from '@/types/categories';
import { ApiError } from '@/types/common';
import type { LoanOut, LoanPaymentIn } from '@/types/loans';

const SELECT_CLASS =
  'flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]';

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

export interface LoanPaymentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  loan: LoanOut | null;
}

export function LoanPaymentDialog({
  open,
  onOpenChange,
  loan,
}: LoanPaymentDialogProps) {
  const { privacyMode } = useAppState();
  const { toast } = useToast();

  const [amountStr, setAmountStr] = React.useState('');
  const [paymentDate, setPaymentDate] = React.useState(getTodayISO);
  const [notes, setNotes] = React.useState('');
  const [createTransaction, setCreateTransaction] = React.useState(false);
  const [accountId, setAccountId] = React.useState('');
  const [categoryId, setCategoryId] = React.useState('');
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const { data: accountsData } = useAccounts({ include_archived: false });
  const accounts = accountsData?.items ?? [];

  const isLent = loan?.direction === 'lent';
  const expectedCategoryType = isLent ? 'income' : 'expense';
  const { data: categories = [] } = useCategories({
    type: expectedCategoryType,
    include_archived: false,
  });

  const flatCategories = React.useMemo(
    () => flattenCategories(categories),
    [categories],
  );

  const addPaymentMutation = useAddLoanPayment();

  React.useEffect(() => {
    if (!open || !loan) return;
    setAmountStr('');
    setPaymentDate(getTodayISO());
    setNotes('');
    setCreateTransaction(false);
    setAccountId('');
    setCategoryId('');
    setErrorMessage(null);
  }, [open, loan?.id]);

  // Pré-seleciona conta padrão assim que as contas estiverem carregadas
  React.useEffect(() => {
    if (!open || !loan || accountId !== '' || accounts.length === 0) return;
    const defaultAcc = accounts.find((a) => a.is_default) ?? accounts[0];
    setAccountId(String(defaultAcc.id));
  }, [open, loan, accountId, accounts]);

  const parsedAccountId = accountId ? Number.parseInt(accountId, 10) : null;

  const handleSettleRemaining = () => {
    if (!loan || loan.remaining_cents <= 0) return;
    setAmountStr(centsToInputString(loan.remaining_cents));
    setErrorMessage(null);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!loan) return;
    setErrorMessage(null);

    const amountCents = parseBRLToCents(amountStr);
    if (amountCents <= 0) {
      setErrorMessage('Informe um valor maior que zero.');
      return;
    }

    if (amountCents > loan.remaining_cents) {
      setErrorMessage(
        'O valor informado excede o saldo restante deste empréstimo.',
      );
      return;
    }

    if (!paymentDate) {
      setErrorMessage('Informe a data do pagamento.');
      return;
    }

    if (createTransaction && parsedAccountId === null) {
      setErrorMessage(
        'Selecione a conta bancária para registrar o lançamento.',
      );
      return;
    }

    const payload: LoanPaymentIn = {
      amount_cents: amountCents,
      payment_date: paymentDate,
      notes: notes.trim(),
      create_transaction: createTransaction,
      account_id: createTransaction ? parsedAccountId : null,
      category_id:
        createTransaction && categoryId
          ? Number.parseInt(categoryId, 10)
          : null,
    };

    try {
      const result = await addPaymentMutation.mutateAsync({
        loanId: loan.id,
        payload,
      });

      if (result.loan.status === 'paid') {
        toast.success(
          '🎉 Empréstimo quitado!',
          isLent
            ? `Você recebeu 100% do empréstimo de "${result.loan.counterparty_name}".`
            : `Você quitou 100% do empréstimo com "${result.loan.counterparty_name}".`,
          5000,
        );
      } else if (isLent) {
        toast.success(
          'Recebimento registrado',
          createTransaction
            ? `Recebimento de "${result.loan.counterparty_name}" e receita efetivada registrados.`
            : `Recebimento de "${result.loan.counterparty_name}" registrado com sucesso.`,
        );
      } else {
        toast.success(
          'Pagamento registrado',
          createTransaction
            ? `Pagamento para "${result.loan.counterparty_name}" e despesa efetivada registrados.`
            : `Pagamento para "${result.loan.counterparty_name}" registrado com sucesso.`,
        );
      }

      onOpenChange(false);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Não foi possível registrar o pagamento. Tente novamente.';
      setErrorMessage(msg);
    }
  };

  if (!loan) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={isLent ? 'Registrar recebimento' : 'Registrar pagamento'}
      description={
        isLent
          ? 'Abata um valor recebido e atualize o saldo restante a receber.'
          : 'Abata uma parcela ou valor pago e atualize o saldo restante a pagar.'
      }
      className="max-w-lg"
    >
      <form
        onSubmit={handleSubmit}
        className="max-h-[78vh] space-y-4 overflow-y-auto pr-1"
      >
        {/* Resumo do Empréstimo */}
        <SubCard className="space-y-2 p-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                {loan.counterparty_name}
              </p>
              {loan.description && (
                <p className="truncate text-xs text-[var(--text-secondary)]">
                  {loan.description}
                </p>
              )}
            </div>
            <Badge
              variant={isLent ? 'success' : 'destructive'}
              className="shrink-0 gap-1 text-[10px]"
            >
              {isLent ? (
                <ArrowUpRight className="h-2.5 w-2.5" />
              ) : (
                <ArrowDownLeft className="h-2.5 w-2.5" />
              )}
              {isLent ? 'A receber' : 'A pagar'}
            </Badge>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2 text-xs">
            <span className="inline-flex items-baseline gap-1 text-[var(--text-secondary)]">
              <span>{isLent ? 'Recebido:' : 'Pago:'}</span>
              <MoneyValue cents={loan.paid_cents} size="xs" />
              <span>de</span>
              <MoneyValue
                cents={loan.total_expected_cents}
                size="xs"
                tone="muted"
              />
            </span>
            <span className="inline-flex items-baseline gap-1 font-medium text-slate-700 dark:text-slate-200">
              <span>Restante:</span>
              <MoneyValue
                cents={loan.remaining_cents}
                size="xs"
                tone={isLent ? 'income' : 'expense'}
              />
            </span>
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

        {/* Valor + atalho Quitar restante e Data */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="loan-payment-amount">Valor (R$) *</Label>
              {loan.remaining_cents > 0 && (
                <button
                  type="button"
                  onClick={handleSettleRemaining}
                  className="inline-flex items-center gap-1 rounded-full bg-cyan-600/12 px-2 py-0.5 text-[11px] font-semibold text-cyan-800 transition-colors hover:bg-cyan-600/20 dark:bg-cyan-400/15 dark:text-cyan-300 dark:hover:bg-cyan-400/25 cursor-pointer"
                >
                  <CheckCheck className="h-3 w-3" />
                  Quitar restante
                </button>
              )}
            </div>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400 dark:text-slate-500">
                R$
              </span>
              <Input
                id="loan-payment-amount"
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
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="loan-payment-date">Data *</Label>
            <Input
              id="loan-payment-date"
              type="date"
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              className="dark:[color-scheme:dark]"
              required
            />
          </div>
        </div>

        {/* Notas */}
        <div className="space-y-1.5">
          <Label htmlFor="loan-payment-notes">Notas (opcional)</Label>
          <Input
            id="loan-payment-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={
              isLent
                ? 'Ex.: Parcela 1 via Pix, pagamento parcial...'
                : 'Ex.: Parcela 1/6, transferência Pix...'
            }
            maxLength={200}
          />
        </div>

        {/* Integração opcional com Conta / Lançamento */}
        <div className="space-y-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)]/60 p-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <Label
                htmlFor="loan-payment-create-tx"
                className="cursor-pointer text-xs font-semibold text-slate-800 dark:text-slate-100"
              >
                Registrar também como lançamento em conta
              </Label>
              <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                Reflete automaticamente este{' '}
                {isLent ? 'recebimento' : 'pagamento'} no saldo e extrato da
                conta bancária.
              </p>
            </div>
            <Switch
              id="loan-payment-create-tx"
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
                    <Label htmlFor="loan-payment-account">Conta *</Label>
                    <select
                      id="loan-payment-account"
                      value={accountId}
                      onChange={(e) => setAccountId(e.target.value)}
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

                  <div className="flex items-start gap-2 rounded-lg border border-blue-200/80 bg-blue-50/70 px-3 py-2 text-[11px] text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      {isLent
                        ? 'Criará uma receita efetivada na conta selecionada.'
                        : 'Criará uma despesa efetivada na conta selecionada.'}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="loan-payment-category">
                      Categoria (opcional — {isLent ? 'receita' : 'despesa'})
                    </Label>
                    <select
                      id="loan-payment-category"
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
            disabled={addPaymentMutation.isPending}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            disabled={
              addPaymentMutation.isPending ||
              (createTransaction && accounts.length === 0)
            }
            className={
              isLent
                ? 'bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400'
                : 'bg-cyan-700 text-white hover:bg-cyan-800 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400'
            }
          >
            {addPaymentMutation.isPending
              ? 'Registrando...'
              : isLent
                ? 'Confirmar recebimento'
                : 'Confirmar pagamento'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
