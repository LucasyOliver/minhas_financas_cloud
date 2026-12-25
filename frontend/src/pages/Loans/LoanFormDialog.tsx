import * as React from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Calculator,
  X,
} from 'lucide-react';

import { useToast } from '@/components/shared/ToastProvider';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useCreateLoan, useUpdateLoan } from '@/hooks/useLoans';
import { centsToInputString, parseBRLToCents } from '@/lib/currency';
import { getDomainTheme } from '@/lib/domainTheme';
import { getTodayISO } from '@/lib/goalUtils';
import { cn } from '@/lib/utils';
import { ApiError } from '@/types/common';
import type {
  LoanCreateIn,
  LoanDirection,
  LoanOut,
  LoanPatchIn,
} from '@/types/loans';

function parsePercentToBps(raw: string): number | null | 'invalid' {
  const cleaned = raw.trim().replace(/%/g, '').replace(/\s/g, '');
  if (!cleaned) return null;
  const normalized = cleaned.includes(',')
    ? cleaned.replace(/\./g, '').replace(',', '.')
    : cleaned;
  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return 'invalid';
  return Math.round(parsed * 100);
}

function bpsToInputString(bps: number): string {
  const pct = bps / 100;
  return pct
    .toLocaleString('pt-BR', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    })
    .replace(/\./g, '');
}

function computeExpectedTotalCents(
  principalCents: number,
  interestBps: number | null,
): number {
  if (principalCents <= 0) return 0;
  if (interestBps === null || interestBps <= 0) return principalCents;
  return Math.round(principalCents * (1 + interestBps / 10000));
}

export interface LoanFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  loan: LoanOut | null;
  defaultDirection?: LoanDirection;
  onSaved?: (loan: LoanOut) => void;
}

export function LoanFormDialog({
  open,
  onOpenChange,
  loan,
  defaultDirection = 'lent',
  onSaved,
}: LoanFormDialogProps) {
  const isEditing = loan !== null;
  const { toast } = useToast();
  const loansTheme = getDomainTheme('loans');

  const createMutation = useCreateLoan();
  const updateMutation = useUpdateLoan();

  const [direction, setDirection] = React.useState<LoanDirection>(defaultDirection);
  const [counterpartyName, setCounterpartyName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [principalStr, setPrincipalStr] = React.useState('');
  const [interestStr, setInterestStr] = React.useState('');
  const [totalExpectedStr, setTotalExpectedStr] = React.useState('');
  const [totalManuallyEdited, setTotalManuallyEdited] = React.useState(false);
  const [startDate, setStartDate] = React.useState(getTodayISO);
  const [dueDate, setDueDate] = React.useState('');
  const [installmentsStr, setInstallmentsStr] = React.useState('1');
  const [notes, setNotes] = React.useState('');
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setErrorMessage(null);
    if (loan) {
      setDirection(loan.direction);
      setCounterpartyName(loan.counterparty_name);
      setDescription(loan.description ?? '');
      setPrincipalStr(centsToInputString(loan.principal_cents));
      setInterestStr(
        loan.interest_rate_bps !== null
          ? bpsToInputString(loan.interest_rate_bps)
          : '',
      );
      setTotalExpectedStr(centsToInputString(loan.total_expected_cents));
      setTotalManuallyEdited(true);
      setStartDate(loan.start_date.slice(0, 10));
      setDueDate(loan.due_date ? loan.due_date.slice(0, 10) : '');
      setInstallmentsStr(String(loan.installments_count));
      setNotes(loan.notes ?? '');
    } else {
      setDirection(defaultDirection);
      setCounterpartyName('');
      setDescription('');
      setPrincipalStr('');
      setInterestStr('');
      setTotalExpectedStr('');
      setTotalManuallyEdited(false);
      setStartDate(getTodayISO());
      setDueDate('');
      setInstallmentsStr('1');
      setNotes('');
    }
  }, [open, loan, defaultDirection]);

  const syncTotalFromPrincipalAndInterest = React.useCallback(
    (nextPrincipalStr: string, nextInterestStr: string) => {
      const principalCents = parseBRLToCents(nextPrincipalStr);
      if (principalCents <= 0) {
        setTotalExpectedStr('');
        return;
      }
      const parsedBps = parsePercentToBps(nextInterestStr);
      const validBps = parsedBps === 'invalid' ? null : parsedBps;
      const computed = computeExpectedTotalCents(principalCents, validBps);
      setTotalExpectedStr(centsToInputString(computed));
    },
    [],
  );

  const handlePrincipalChange = (value: string) => {
    setPrincipalStr(value);
    if (!totalManuallyEdited) {
      syncTotalFromPrincipalAndInterest(value, interestStr);
    }
  };

  const handleInterestChange = (value: string) => {
    setInterestStr(value);
    if (!totalManuallyEdited) {
      syncTotalFromPrincipalAndInterest(principalStr, value);
    }
  };

  const handleClearInterest = () => {
    setInterestStr('');
    if (!totalManuallyEdited) {
      syncTotalFromPrincipalAndInterest(principalStr, '');
    }
  };

  const handleRecalculateTotal = () => {
    syncTotalFromPrincipalAndInterest(principalStr, interestStr);
    setTotalManuallyEdited(false);
  };

  const isSubmitting = createMutation.isPending || updateMutation.isPending;

  const principalCentsPreview = parseBRLToCents(principalStr);
  const parsedBpsPreview = parsePercentToBps(interestStr);
  const computedExpectedPreview =
    principalCentsPreview > 0
      ? computeExpectedTotalCents(
          principalCentsPreview,
          parsedBpsPreview === 'invalid' ? null : parsedBpsPreview,
        )
      : 0;
  const currentTotalCentsPreview = parseBRLToCents(totalExpectedStr);
  const showRecalculateButton =
    principalCentsPreview > 0 &&
    computedExpectedPreview !== currentTotalCentsPreview;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedCounterparty = counterpartyName.trim();
    if (!trimmedCounterparty) {
      setErrorMessage('Informe o nome da pessoa ou instituição (contraparte).');
      return;
    }

    const principalCents = parseBRLToCents(principalStr);
    if (principalCents <= 0) {
      setErrorMessage('O valor principal deve ser maior que zero.');
      return;
    }

    const parsedInterest = parsePercentToBps(interestStr);
    if (parsedInterest === 'invalid') {
      setErrorMessage('Informe uma taxa de juros válida (0% ou maior).');
      return;
    }

    const totalExpectedCents = totalExpectedStr.trim()
      ? parseBRLToCents(totalExpectedStr)
      : computeExpectedTotalCents(principalCents, parsedInterest);

    if (totalExpectedCents < principalCents) {
      setErrorMessage(
        'O valor total esperado não pode ser menor que o valor principal.',
      );
      return;
    }

    if (isEditing && loan && totalExpectedCents < loan.paid_cents) {
      setErrorMessage(
        'O valor total esperado não pode ser menor que o valor já pago/recebido.',
      );
      return;
    }

    if (!startDate) {
      setErrorMessage('Informe a data de início.');
      return;
    }

    const installmentsCount = Number.parseInt(installmentsStr, 10);
    if (!Number.isFinite(installmentsCount) || installmentsCount < 1) {
      setErrorMessage('A quantidade de parcelas deve ser pelo menos 1.');
      return;
    }

    try {
      if (isEditing && loan) {
        const hadInterest = loan.interest_rate_bps !== null;
        const hadDueDate = Boolean(loan.due_date);

        const payload: LoanPatchIn = {
          direction,
          counterparty_name: trimmedCounterparty,
          description: description.trim(),
          principal_cents: principalCents,
          total_expected_cents: totalExpectedCents,
          start_date: startDate,
          installments_count: installmentsCount,
          notes: notes.trim(),
          ...(parsedInterest !== null
            ? { interest_rate_bps: parsedInterest, clear_interest_rate: false }
            : hadInterest
              ? { clear_interest_rate: true }
              : {}),
          ...(dueDate
            ? { due_date: dueDate, clear_due_date: false }
            : hadDueDate
              ? { clear_due_date: true }
              : {}),
        };

        const updated = await updateMutation.mutateAsync({
          id: loan.id,
          payload,
        });
        toast.success(
          'Empréstimo atualizado',
          `Registro com "${updated.counterparty_name}" salvo com sucesso.`,
        );
        onSaved?.(updated);
        onOpenChange(false);
      } else {
        const payload: LoanCreateIn = {
          direction,
          counterparty_name: trimmedCounterparty,
          description: description.trim(),
          principal_cents: principalCents,
          interest_rate_bps: parsedInterest,
          total_expected_cents: totalExpectedCents,
          start_date: startDate,
          due_date: dueDate || null,
          installments_count: installmentsCount,
          notes: notes.trim(),
        };

        const created = await createMutation.mutateAsync(payload);
        toast.success(
          'Empréstimo cadastrado',
          created.direction === 'lent'
            ? `Empréstimo a receber de "${created.counterparty_name}" criado.`
            : `Empréstimo a pagar para "${created.counterparty_name}" criado.`,
        );
        onSaved?.(created);
        onOpenChange(false);
      }
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Não foi possível salvar o empréstimo. Tente novamente.';
      setErrorMessage(msg);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEditing ? 'Editar empréstimo' : 'Novo empréstimo'}
      description={
        isEditing
          ? 'Atualize valores, juros, vencimento, parcelas ou observações.'
          : 'Controle dinheiro emprestado a terceiros ou tomado emprestado.'
      }
      className="max-w-xl"
    >
      <form
        onSubmit={handleSubmit}
        className="max-h-[78vh] space-y-4 overflow-y-auto pr-1"
      >
        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Direção */}
        <div className="space-y-1.5">
          <Label>Tipo de empréstimo *</Label>
          <div
            role="radiogroup"
            aria-label="Direção do empréstimo"
            className="grid grid-cols-1 gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-slate-100/80 p-1 sm:grid-cols-2 dark:bg-slate-800/70"
          >
            <button
              type="button"
              role="radio"
              aria-checked={direction === 'lent'}
              onClick={() => setDirection('lent')}
              className={cn(
                'flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all cursor-pointer',
                direction === 'lent'
                  ? 'bg-emerald-600 text-white shadow-xs dark:bg-emerald-500 dark:text-slate-950'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
              )}
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
              Emprestei (A receber)
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={direction === 'borrowed'}
              onClick={() => setDirection('borrowed')}
              className={cn(
                'flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all cursor-pointer',
                direction === 'borrowed'
                  ? 'bg-red-600 text-white shadow-xs dark:bg-red-500 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
              )}
            >
              <ArrowDownLeft className="h-3.5 w-3.5" />
              Tomei emprestado (A pagar)
            </button>
          </div>
        </div>

        {/* Contraparte e Descrição */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="loan-counterparty">
              {direction === 'lent'
                ? 'Quem recebeu (contraparte) *'
                : 'De quem pegou (contraparte) *'}
            </Label>
            <Input
              id="loan-counterparty"
              value={counterpartyName}
              onChange={(e) => setCounterpartyName(e.target.value)}
              placeholder={
                direction === 'lent'
                  ? 'Ex.: João Silva, Maria...'
                  : 'Ex.: Banco X, Carlos...'
              }
              maxLength={120}
              required
              autoFocus
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="loan-description">Descrição (opcional)</Label>
            <Input
              id="loan-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex.: Reforma, conserto do carro..."
              maxLength={200}
            />
          </div>
        </div>

        {/* Principal, Juros e Total esperado */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="loan-principal">Valor principal (R$) *</Label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400 dark:text-slate-500">
                R$
              </span>
              <Input
                id="loan-principal"
                type="text"
                inputMode="decimal"
                value={principalStr}
                onChange={(e) => handlePrincipalChange(e.target.value)}
                placeholder="1.000,00"
                className="pl-9 tabular-nums"
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-1">
              <Label htmlFor="loan-interest">Juros (% opcional)</Label>
              {interestStr !== '' && (
                <button
                  type="button"
                  onClick={handleClearInterest}
                  className="inline-flex items-center gap-0.5 text-[11px] font-medium text-slate-500 transition-colors hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                  Limpar
                </button>
              )}
            </div>
            <div className="relative">
              <Input
                id="loan-interest"
                type="text"
                inputMode="decimal"
                value={interestStr}
                onChange={(e) => handleInterestChange(e.target.value)}
                placeholder="Ex.: 1,5"
                className="pr-8 tabular-nums"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400 dark:text-slate-500">
                %
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-1">
              <Label htmlFor="loan-total-expected">Total esperado (R$) *</Label>
              {showRecalculateButton && (
                <button
                  type="button"
                  onClick={handleRecalculateTotal}
                  className="inline-flex items-center gap-0.5 text-[11px] font-medium text-cyan-700 transition-colors hover:text-cyan-800 dark:text-cyan-300 dark:hover:text-cyan-200 cursor-pointer"
                  title="Recalcular com base no valor principal e juros"
                >
                  <Calculator className="h-3 w-3" />
                  Recalcular
                </button>
              )}
            </div>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400 dark:text-slate-500">
                R$
              </span>
              <Input
                id="loan-total-expected"
                type="text"
                inputMode="decimal"
                value={totalExpectedStr}
                onChange={(e) => {
                  setTotalManuallyEdited(true);
                  setTotalExpectedStr(e.target.value);
                }}
                placeholder="1.000,00"
                className="pl-9 tabular-nums"
                required
              />
            </div>
          </div>
        </div>

        {/* Datas e Parcelas */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="loan-start-date">Data de início *</Label>
            <Input
              id="loan-start-date"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="dark:[color-scheme:dark]"
              required
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-1">
              <Label htmlFor="loan-due-date">Vencimento (opcional)</Label>
              {dueDate && (
                <button
                  type="button"
                  onClick={() => setDueDate('')}
                  className="inline-flex items-center gap-0.5 text-[11px] font-medium text-slate-500 transition-colors hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                  Limpar
                </button>
              )}
            </div>
            <Input
              id="loan-due-date"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="dark:[color-scheme:dark]"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="loan-installments">Parcelas *</Label>
            <Input
              id="loan-installments"
              type="number"
              min={1}
              max={600}
              step={1}
              value={installmentsStr}
              onChange={(e) => setInstallmentsStr(e.target.value)}
              className="tabular-nums"
              required
            />
          </div>
        </div>

        {/* Notas */}
        <div className="space-y-1.5">
          <Label htmlFor="loan-notes">Observações (opcional)</Label>
          <textarea
            id="loan-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Combinado de pagamento, chave Pix, condições acordadas..."
            className="flex w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs transition-colors placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
        </div>

        {/* Rodapé */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            disabled={isSubmitting}
            className={loansTheme.cta}
          >
            {isSubmitting
              ? 'Salvando...'
              : isEditing
                ? 'Salvar alterações'
                : 'Cadastrar empréstimo'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
