import * as React from 'react';
import { CheckCircle2, Info, Sparkles } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useAccounts } from '@/hooks/useAccounts';
import { usePayInvoice } from '@/hooks/useCards';
import {
  centsToInputString,
  formatCentsToBRL,
  MONTH_NAMES_PT,
  parseBRLToCents,
} from '@/lib/currency';
import { useAppState } from '@/stores/appStore';
import type { InvoiceSummaryOut } from '@/types/cards';
import { ApiError } from '@/types/common';

export interface InvoicePaymentTarget {
  cardName: string;
  cardColor: string;
  defaultPaymentAccountId?: number | null;
  invoice: InvoiceSummaryOut;
}

interface InvoicePaymentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: InvoicePaymentTarget | null;
}

function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function InvoicePaymentDialog({
  open,
  onOpenChange,
  target,
}: InvoicePaymentDialogProps) {
  const { year, month } = useAppState();
  const { data: accountsData } = useAccounts({
    year,
    month,
    include_archived: false,
  });
  const activeAccounts = accountsData?.items ?? [];

  const payMutation = usePayInvoice();

  const [accountId, setAccountId] = React.useState<string>('');
  const [amountText, setAmountText] = React.useState<string>('');
  const [paymentDate, setPaymentDate] = React.useState<string>(getTodayISO());
  const [notes, setNotes] = React.useState<string>('');
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open || !target) return;
    setErrorMessage(null);

    const preferredAccountId =
      target.defaultPaymentAccountId ??
      activeAccounts.find((acc) => acc.is_default)?.id ??
      activeAccounts[0]?.id;

    setAccountId(preferredAccountId ? String(preferredAccountId) : '');
    setAmountText(
      centsToInputString(Math.max(0, target.invoice.remaining_cents)),
    );
    setPaymentDate(getTodayISO());
    setNotes('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, target?.invoice.id]);

  React.useEffect(() => {
    if (!open || !target || accountId || activeAccounts.length === 0) return;
    const preferredAccountId =
      target.defaultPaymentAccountId ??
      activeAccounts.find((acc) => acc.is_default)?.id ??
      activeAccounts[0]?.id;
    if (preferredAccountId) {
      setAccountId(String(preferredAccountId));
    }
  }, [open, target, accountId, activeAccounts]);

  const remainingCents = target?.invoice.remaining_cents ?? 0;
  const amountCents = parseBRLToCents(amountText);

  const paymentFeedback = React.useMemo(() => {
    if (amountCents <= 0) return null;
    if (amountCents < remainingCents) {
      const restCents = remainingCents - amountCents;
      return {
        tone: 'warning' as const,
        message: `Pagamento parcial — restarão ${formatCentsToBRL(restCents)} na fatura`,
      };
    }
    if (amountCents === remainingCents) {
      return {
        tone: 'success' as const,
        message: 'Quitação integral da fatura',
      };
    }
    const creditCents = amountCents - remainingCents;
    return {
      tone: 'info' as const,
      message: `Pagamento excedente — gerará ${formatCentsToBRL(creditCents)} de crédito na próxima fatura`,
    };
  }, [amountCents, remainingCents]);

  const handleSubmit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setErrorMessage(null);

    if (!target || target.invoice.id === null) {
      setErrorMessage('Esta fatura ainda não possui lançamentos para pagamento.');
      return;
    }

    const parsedAccountId = Number.parseInt(accountId, 10);
    if (!Number.isFinite(parsedAccountId)) {
      setErrorMessage('Selecione a conta bancária de onde sairá o pagamento.');
      return;
    }

    if (amountCents <= 0) {
      setErrorMessage('Informe um valor de pagamento maior que R$ 0,00.');
      return;
    }

    if (!paymentDate) {
      setErrorMessage('Informe a data do pagamento.');
      return;
    }

    try {
      await payMutation.mutateAsync({
        invoiceId: target.invoice.id,
        payload: {
          account_id: parsedAccountId,
          amount_cents: amountCents,
          payment_date: paymentDate,
          notes: notes.trim() || null,
        },
      });
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage(
          'Não foi possível registrar o pagamento. Tente novamente.',
        );
      }
    }
  };

  const handleFormKeyDown = (event: React.KeyboardEvent<HTMLFormElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      void handleSubmit();
    }
  };

  const competenceLabel = target
    ? `${MONTH_NAMES_PT[target.invoice.reference_month - 1] ?? ''} de ${target.invoice.reference_year}`
    : '';

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Registrar pagamento de fatura"
      description={
        target
          ? `${target.cardName} · Fatura de ${competenceLabel}`
          : undefined
      }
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

        {target && (
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/40">
            <div>
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                Total líquido
              </span>
              <span className="mt-0.5 block font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {formatCentsToBRL(target.invoice.net_due_cents)}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                Já pago
              </span>
              <span className="mt-0.5 block font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                {formatCentsToBRL(target.invoice.paid_cents)}
              </span>
            </div>
            <div className="text-right">
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                Restante
              </span>
              <span className="mt-0.5 block font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {formatCentsToBRL(target.invoice.remaining_cents)}
              </span>
            </div>
          </div>
        )}

        <div>
          <Label htmlFor="payment-account" className="mb-1.5">
            Conta bancária *
          </Label>
          <select
            id="payment-account"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]"
            required
          >
            {activeAccounts.length === 0 ? (
              <option value="">Nenhuma conta ativa encontrada</option>
            ) : (
              activeAccounts.map((acc) => (
                <option key={acc.id} value={String(acc.id)}>
                  {acc.name} ({formatCentsToBRL(acc.current_balance_cents)})
                </option>
              ))
            )}
          </select>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <Label htmlFor="payment-amount">Valor (R$) *</Label>
              {remainingCents > 0 && amountCents !== remainingCents && (
                <button
                  type="button"
                  onClick={() =>
                    setAmountText(centsToInputString(remainingCents))
                  }
                  className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                >
                  Valor restante
                </button>
              )}
            </div>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400">
                R$
              </span>
              <Input
                id="payment-amount"
                value={amountText}
                onChange={(e) => setAmountText(e.target.value)}
                placeholder="0,00"
                className="pl-9 text-right tabular-nums"
                autoFocus
                required
              />
            </div>
          </div>

          <div>
            <Label htmlFor="payment-date" className="mb-1.5">
              Data do pagamento *
            </Label>
            <Input
              id="payment-date"
              type="date"
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              required
            />
          </div>
        </div>

        {/* Dynamic real-time payment classification feedback */}
        {paymentFeedback && (
          <div
            className={
              paymentFeedback.tone === 'success'
                ? 'flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-medium text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                : paymentFeedback.tone === 'warning'
                  ? 'flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300'
                  : 'flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5 text-xs font-medium text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300'
            }
          >
            {paymentFeedback.tone === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : paymentFeedback.tone === 'warning' ? (
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{paymentFeedback.message}</span>
          </div>
        )}

        <div>
          <Label htmlFor="payment-notes" className="mb-1.5">
            Observação (opcional)
          </Label>
          <Input
            id="payment-notes"
            placeholder="Ex.: Pagamento via PIX, 1ª parcela do pagamento..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={payMutation.isPending}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            disabled={
              payMutation.isPending ||
              activeAccounts.length === 0 ||
              amountCents <= 0
            }
          >
            {payMutation.isPending ? 'Registrando...' : 'Confirmar pagamento'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
