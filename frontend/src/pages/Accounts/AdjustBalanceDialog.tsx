import * as React from 'react';
import { ArrowDownRight, ArrowUpRight, CheckCircle2, Scale } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useAdjustAccountBalance } from '@/hooks/useTransactions';
import {
  centsToInputString,
  formatCentsToBRL,
  parseBRLToCents,
} from '@/lib/currency';
import { cn } from '@/lib/utils';
import { AccountIcon } from '@/pages/Accounts/AccountFormDialog';
import type { AccountSummaryOut } from '@/types/accounts';
import { ApiError } from '@/types/common';

function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

interface AdjustBalanceDialogProps {
  account: AccountSummaryOut | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AdjustBalanceDialog({
  account,
  open,
  onOpenChange,
}: AdjustBalanceDialogProps) {
  const adjustMutation = useAdjustAccountBalance();

  const [targetBalanceText, setTargetBalanceText] = React.useState('0,00');
  const [date, setDate] = React.useState(getTodayISO);
  const [description, setDescription] = React.useState('Ajuste de saldo');
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open || !account) return;
    setErrorMessage(null);
    setTargetBalanceText(centsToInputString(account.current_balance_cents));
    setDate(getTodayISO());
    setDescription('Ajuste de saldo');
  }, [open, account]);

  if (!account) return null;

  const targetCents = parseBRLToCents(targetBalanceText);
  const diffCents = targetCents - account.current_balance_cents;

  const handleSubmit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setErrorMessage(null);

    if (diffCents === 0) {
      setErrorMessage('O novo saldo informado já corresponde ao saldo atual da conta.');
      return;
    }

    if (!date) {
      setErrorMessage('Informe a data do ajuste.');
      return;
    }

    try {
      await adjustMutation.mutateAsync({
        id: account.id,
        payload: {
          target_balance_cents: targetCents,
          date,
          description: description.trim() || 'Ajuste de saldo',
        },
      });
      onOpenChange(false);
    } catch (error) {
      if (error instanceof ApiError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage('Não foi possível ajustar o saldo da conta. Tente novamente.');
      }
    }
  };

  const handleFormKeyDown = (event: React.KeyboardEvent<HTMLFormElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      void handleSubmit();
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Ajustar saldo da conta"
      description="Cria automaticamente um lançamento efetivado com a diferença para reconciliar o saldo."
      className="max-w-md"
    >
      <form
        onSubmit={handleSubmit}
        onKeyDown={handleFormKeyDown}
        className="space-y-4"
      >
        {errorMessage && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            {errorMessage}
          </div>
        )}

        {/* Conta e saldo atual */}
        <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-3 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="flex min-w-0 items-center gap-3">
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white shadow-xs"
              style={{ backgroundColor: account.color || '#2563EB' }}
            >
              <AccountIcon name={account.icon} className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                {account.name}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Saldo efetivado atual
              </p>
            </div>
          </div>
          <span
            className={cn(
              'shrink-0 text-sm font-semibold tabular-nums',
              account.current_balance_cents > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : account.current_balance_cents < 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-slate-700 dark:text-slate-200',
            )}
          >
            {formatCentsToBRL(account.current_balance_cents)}
          </span>
        </div>

        {/* Novo saldo desejado */}
        <div>
          <Label htmlFor="adjust-target-balance" className="mb-1.5">
            Novo saldo desejado (R$) *
          </Label>
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400">
              R$
            </span>
            <Input
              id="adjust-target-balance"
              value={targetBalanceText}
              onChange={(e) => setTargetBalanceText(e.target.value)}
              placeholder="0,00"
              className="pl-9 text-right text-base font-semibold tabular-nums"
              autoFocus
              required
            />
          </div>
          <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
            Aceita valores positivos ou negativos (ex.: 1.250,00 ou -150,00).
          </p>
        </div>

        {/* Preview da diferença */}
        <div
          className={cn(
            'flex items-start gap-3 rounded-xl border px-3.5 py-3 text-xs transition-colors',
            diffCents > 0
              ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300'
              : diffCents < 0
                ? 'border-red-200 bg-red-50/70 text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300'
                : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400',
          )}
        >
          <div className="mt-0.5 shrink-0">
            {diffCents > 0 ? (
              <ArrowUpRight className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            ) : diffCents < 0 ? (
              <ArrowDownRight className="h-4 w-4 text-red-600 dark:text-red-400" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-slate-400" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">
                {diffCents > 0
                  ? 'Receita de ajuste'
                  : diffCents < 0
                    ? 'Despesa de ajuste'
                    : 'Sem diferença'}
              </span>
              <span className="font-semibold tabular-nums">
                {diffCents > 0
                  ? `+${formatCentsToBRL(diffCents)}`
                  : formatCentsToBRL(diffCents)}
              </span>
            </div>
            <p className="mt-0.5 opacity-85">
              {diffCents > 0
                ? 'Será lançado um crédito efetivado para elevar o saldo até o valor desejado.'
                : diffCents < 0
                  ? 'Será lançado um débito efetivado para reduzir o saldo até o valor desejado.'
                  : 'O valor digitado já bate com o saldo atual desta conta.'}
            </p>
          </div>
        </div>

        {/* Data e descrição */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="adjust-date" className="mb-1.5">
              Data do ajuste *
            </Label>
            <Input
              id="adjust-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>

          <div>
            <Label htmlFor="adjust-description" className="mb-1.5">
              Descrição
            </Label>
            <Input
              id="adjust-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ajuste de saldo"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={adjustMutation.isPending}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            disabled={adjustMutation.isPending || diffCents === 0}
          >
            <Scale className="h-4 w-4" />
            {adjustMutation.isPending ? 'Ajustando...' : 'Confirmar ajuste'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
