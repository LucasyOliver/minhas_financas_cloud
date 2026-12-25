import * as React from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Calculator,
  Info,
  Landmark,
  Layers,
  Lock,
  Percent,
  X,
} from 'lucide-react';

import { formatMoneyMasked, MoneyValue } from '@/components/shared/MoneyValue';
import { useToast } from '@/components/shared/ToastProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SubCard } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useAccounts } from '@/hooks/useAccounts';
import { useCategories } from '@/hooks/useCategories';
import { useCreateLoan, useUpdateLoan } from '@/hooks/useLoans';
import {
  centsToInputString,
  formatPercentBR,
  parseBRLToCents,
} from '@/lib/currency';
import { getDomainTheme } from '@/lib/domainTheme';
import { getTodayISO } from '@/lib/goalUtils';
import { cn } from '@/lib/utils';
import { CategoryIcon } from '@/pages/Categories/CategoryFormDialog';
import {
  bpsToInputString,
  calculateLoanSchedule,
  parsePercentToBps,
} from '@/pages/Loans/loanMath';
import { useAppState } from '@/stores/appStore';
import type { CategoryOut } from '@/types/categories';
import { ApiError } from '@/types/common';
import type {
  LoanCetMode,
  LoanCreateIn,
  LoanDirection,
  LoanOut,
  LoanPatchIn,
} from '@/types/loans';

const SELECT_CLASS =
  'flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]';

const OPTION_CLASS =
  'bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100';

const SPECIAL_LOAN_CATEGORY_NAME = 'Empréstimos';

interface FlatCategoryOption {
  id: number;
  label: string;
}

function flattenCompatibleCategories(
  categories: CategoryOut[],
): FlatCategoryOption[] {
  const result: FlatCategoryOption[] = [];
  for (const cat of categories) {
    if (cat.is_archived) continue;
    const isAutoSpecialRoot =
      cat.parent_id === null && cat.name === SPECIAL_LOAN_CATEGORY_NAME;
    if (!isAutoSpecialRoot) {
      result.push({ id: cat.id, label: cat.name });
    }
    for (const sub of cat.subcategories ?? []) {
      if (sub.is_archived) continue;
      result.push({ id: sub.id, label: `${cat.name} › ${sub.name}` });
    }
  }
  return result;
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
  const { privacyMode, showPercentagesInPrivacy } = useAppState();
  const hidePercent = privacyMode && !showPercentagesInPrivacy;
  const { toast } = useToast();
  const loansTheme = getDomainTheme('loans');

  const createMutation = useCreateLoan();
  const updateMutation = useUpdateLoan();

  const [direction, setDirection] =
    React.useState<LoanDirection>(defaultDirection);
  const [counterpartyName, setCounterpartyName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [principalStr, setPrincipalStr] = React.useState('');
  const [cetMode, setCetMode] = React.useState<LoanCetMode>('monthly');
  const [interestStr, setInterestStr] = React.useState('');
  const [totalExpectedStr, setTotalExpectedStr] = React.useState('');
  const [totalManuallyEdited, setTotalManuallyEdited] = React.useState(false);
  const [startDate, setStartDate] = React.useState(getTodayISO);
  const [dueDate, setDueDate] = React.useState('');
  const [installmentsStr, setInstallmentsStr] = React.useState('1');
  const [startInstallmentStr, setStartInstallmentStr] = React.useState('1');
  const [accountId, setAccountId] = React.useState('');
  const [categoryId, setCategoryId] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const accountDefaultAppliedRef = React.useRef(false);

  const { data: accountsData } = useAccounts({ include_archived: false });
  const accounts = accountsData?.items ?? [];

  const expectedCategoryType = direction === 'lent' ? 'income' : 'expense';
  const { data: categories = [] } = useCategories({
    type: expectedCategoryType,
    include_archived: false,
  });

  const flatCategories = React.useMemo(
    () => flattenCompatibleCategories(categories),
    [categories],
  );

  // Empréstimo com parcelas já efetivadas bloqueia mudanças estruturais no backend
  const hasEffectiveInstallments =
    isEditing &&
    loan !== null &&
    loan.has_materialized_installments &&
    loan.payments_count > 0;

  // Empréstimo legado com pagamentos manuais não pode virar parcelado automático
  const hasLegacyManualPayments =
    isEditing &&
    loan !== null &&
    !loan.has_materialized_installments &&
    loan.payments_count > 0;

  // Inicialização ao abrir o modal
  React.useEffect(() => {
    if (!open) return;
    setErrorMessage(null);
    accountDefaultAppliedRef.current = false;

    if (loan) {
      setDirection(loan.direction);
      setCounterpartyName(loan.counterparty_name);
      setDescription(loan.description ?? '');
      setPrincipalStr(centsToInputString(loan.principal_cents));
      setCetMode(loan.cet_mode ?? 'monthly');
      setInterestStr(
        loan.interest_rate_bps !== null
          ? bpsToInputString(loan.interest_rate_bps)
          : '',
      );
      setTotalExpectedStr(centsToInputString(loan.total_expected_cents));

      const purePrice = calculateLoanSchedule({
        principalCents: loan.principal_cents,
        installmentsCount: loan.installments_count,
        cetMode: loan.cet_mode ?? 'monthly',
        cetRateBps: loan.interest_rate_bps,
      });
      setTotalManuallyEdited(
        loan.total_expected_cents !== purePrice.totalExpectedCents,
      );

      setStartDate(loan.start_date.slice(0, 10));
      setDueDate(loan.due_date ? loan.due_date.slice(0, 10) : '');
      setInstallmentsStr(String(loan.installments_count));
      setStartInstallmentStr(String(loan.start_installment ?? 1));
      setAccountId(loan.account_id !== null ? String(loan.account_id) : '');
      const isSpecialAutoCat =
        loan.category_name === SPECIAL_LOAN_CATEGORY_NAME;
      setCategoryId(
        loan.category_id !== null && !isSpecialAutoCat
          ? String(loan.category_id)
          : '',
      );
      setNotes(loan.notes ?? '');
      accountDefaultAppliedRef.current = true;
    } else {
      setDirection(defaultDirection);
      setCounterpartyName('');
      setDescription('');
      setPrincipalStr('');
      setCetMode('monthly');
      setInterestStr('');
      setTotalExpectedStr('');
      setTotalManuallyEdited(false);
      setStartDate(getTodayISO());
      setDueDate('');
      setInstallmentsStr('1');
      setStartInstallmentStr('1');
      setAccountId('');
      setCategoryId('');
      setNotes('');
    }
  }, [open, loan, defaultDirection]);

  // Pré-seleciona automaticamente a conta padrão ativa ao criar novo empréstimo
  React.useEffect(() => {
    if (
      !open ||
      isEditing ||
      accountDefaultAppliedRef.current ||
      accounts.length === 0
    ) {
      return;
    }
    const defaultAcc = accounts.find((a) => a.is_default) ?? accounts[0];
    setAccountId(String(defaultAcc.id));
    accountDefaultAppliedRef.current = true;
  }, [open, isEditing, accounts]);

  const parsedInstallmentsRaw = Number.parseInt(installmentsStr, 10);
  const safeInstallmentsCount =
    Number.isFinite(parsedInstallmentsRaw) && parsedInstallmentsRaw >= 1
      ? Math.min(600, parsedInstallmentsRaw)
      : 1;

  const parsedStartInstRaw = Number.parseInt(startInstallmentStr, 10);
  const safeStartInstallment =
    Number.isFinite(parsedStartInstRaw) && parsedStartInstRaw >= 1
      ? parsedStartInstRaw
      : 1;

  const syncTotalFromSchedule = React.useCallback(
    (
      nextPrincipalStr: string,
      nextInterestStr: string,
      nextCetMode: LoanCetMode,
      nextInstallmentsCount: number,
    ) => {
      const principalCents = parseBRLToCents(nextPrincipalStr);
      if (principalCents <= 0) {
        setTotalExpectedStr('');
        return;
      }
      const parsedBps = parsePercentToBps(nextInterestStr);
      const validBps = parsedBps === 'invalid' ? null : parsedBps;
      const schedule = calculateLoanSchedule({
        principalCents,
        installmentsCount: Math.max(1, nextInstallmentsCount),
        cetMode: nextCetMode,
        cetRateBps: validBps,
      });
      setTotalExpectedStr(centsToInputString(schedule.totalExpectedCents));
    },
    [],
  );

  const handleDirectionChange = (nextDir: LoanDirection) => {
    if (hasEffectiveInstallments || nextDir === direction) return;
    setDirection(nextDir);
    setCategoryId('');
  };

  const handlePrincipalChange = (value: string) => {
    setPrincipalStr(value);
    if (!totalManuallyEdited) {
      syncTotalFromSchedule(value, interestStr, cetMode, safeInstallmentsCount);
    }
  };

  const handleCetModeChange = (nextMode: LoanCetMode) => {
    if (hasEffectiveInstallments || nextMode === cetMode) return;
    setCetMode(nextMode);
    if (!totalManuallyEdited) {
      syncTotalFromSchedule(
        principalStr,
        interestStr,
        nextMode,
        safeInstallmentsCount,
      );
    }
  };

  const handleInterestChange = (value: string) => {
    setInterestStr(value);
    if (!totalManuallyEdited) {
      syncTotalFromSchedule(
        principalStr,
        value,
        cetMode,
        safeInstallmentsCount,
      );
    }
  };

  const handleClearInterest = () => {
    setInterestStr('');
    if (!totalManuallyEdited) {
      syncTotalFromSchedule(principalStr, '', cetMode, safeInstallmentsCount);
    }
  };

  const handleInstallmentsChange = (value: string) => {
    setInstallmentsStr(value);
    const nextCount = Number.parseInt(value, 10);
    if (Number.isFinite(nextCount) && nextCount >= 1) {
      const currentStart = Number.parseInt(startInstallmentStr, 10);
      if (Number.isFinite(currentStart) && currentStart > nextCount) {
        setStartInstallmentStr(String(nextCount));
      }
      if (!totalManuallyEdited) {
        syncTotalFromSchedule(principalStr, interestStr, cetMode, nextCount);
      }
    }
  };

  const handleRecalculateFromCet = () => {
    syncTotalFromSchedule(
      principalStr,
      interestStr,
      cetMode,
      safeInstallmentsCount,
    );
    setTotalManuallyEdited(false);
  };

  const isSubmitting = createMutation.isPending || updateMutation.isPending;

  const principalCentsPreview = parseBRLToCents(principalStr);
  const parsedBpsPreview = parsePercentToBps(interestStr);
  const validBpsPreview =
    parsedBpsPreview === 'invalid' ? null : parsedBpsPreview;

  const priceSchedule = React.useMemo(
    () =>
      calculateLoanSchedule({
        principalCents: principalCentsPreview,
        installmentsCount: safeInstallmentsCount,
        cetMode,
        cetRateBps: validBpsPreview,
      }),
    [principalCentsPreview, safeInstallmentsCount, cetMode, validBpsPreview],
  );

  const currentTotalCentsPreview = parseBRLToCents(totalExpectedStr);
  const isManualOverrideActive =
    totalManuallyEdited &&
    principalCentsPreview > 0 &&
    totalExpectedStr.trim() !== '' &&
    currentTotalCentsPreview !== priceSchedule.totalExpectedCents;

  const effectivePreview = React.useMemo(
    () =>
      calculateLoanSchedule({
        principalCents: principalCentsPreview,
        installmentsCount: safeInstallmentsCount,
        cetMode,
        cetRateBps: validBpsPreview,
        totalExpectedCentsOverride: isManualOverrideActive
          ? currentTotalCentsPreview
          : null,
      }),
    [
      principalCentsPreview,
      safeInstallmentsCount,
      cetMode,
      validBpsPreview,
      isManualOverrideActive,
      currentTotalCentsPreview,
    ],
  );

  const showRecalculateButton =
    !hasEffectiveInstallments &&
    principalCentsPreview > 0 &&
    (isManualOverrideActive ||
      (totalManuallyEdited &&
        currentTotalCentsPreview !== priceSchedule.totalExpectedCents));

  const hasSelectedAccount = accountId !== '';
  const selectedAccountExists = accounts.some(
    (acc) => String(acc.id) === accountId,
  );
  const selectedCategoryExists = flatCategories.some(
    (cat) => String(cat.id) === categoryId,
  );

  // Resumo contextual das parcelas (padrão TransactionDrawer)
  const installmentSummaryText = React.useMemo(() => {
    if (safeInstallmentsCount <= 1) return null;
    if (safeStartInstallment > safeInstallmentsCount) return null;
    const generatedCount = safeInstallmentsCount - safeStartInstallment + 1;
    const priorCount = safeStartInstallment - 1;
    const priorSuffix =
      priorCount === 0
        ? ''
        : priorCount === 1
          ? ' — parcela 1 conta como já paga.'
          : ` — parcelas 1 a ${priorCount} contam como já pagas.`;

    if (hasSelectedAccount) {
      if (generatedCount === 1) {
        return `Será gerada 1 parcela (${safeStartInstallment}/${safeInstallmentsCount}) nos Lançamentos${priorSuffix || '.'}`;
      }
      return `Serão geradas ${generatedCount} parcelas (${safeStartInstallment}/${safeInstallmentsCount} até ${safeInstallmentsCount}/${safeInstallmentsCount}) nos Lançamentos${priorSuffix || '.'}`;
    }

    return `Controle manual em ${safeInstallmentsCount} parcelas (sem lançamentos automáticos em conta)${priorSuffix || '.'}`;
  }, [safeInstallmentsCount, safeStartInstallment, hasSelectedAccount]);

  const equivalentRateText = React.useMemo(() => {
    if (validBpsPreview === null || validBpsPreview <= 0) return null;
    if (cetMode === 'monthly' && priceSchedule.cetAnnualBps !== null) {
      return `Equivalente: ${
        hidePercent
          ? '••%'
          : formatPercentBR(priceSchedule.cetAnnualBps / 100)
      } a.a.`;
    }
    if (cetMode === 'annual' && priceSchedule.cetMonthlyBps !== null) {
      return `Equivalente: ${
        hidePercent
          ? '••%'
          : formatPercentBR(priceSchedule.cetMonthlyBps / 100)
      } a.m.`;
    }
    return null;
  }, [validBpsPreview, cetMode, priceSchedule, hidePercent]);

  const dueDateHint = React.useMemo(() => {
    if (safeInstallmentsCount > 1) {
      const clampedStart = Math.min(
        safeStartInstallment,
        safeInstallmentsCount,
      );
      return `Vencimento da parcela ${clampedStart}/${safeInstallmentsCount} (as demais vencem mensalmente)`;
    }
    return 'Opcional — se vazio, usa a data de início';
  }, [safeInstallmentsCount, safeStartInstallment]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedCounterparty = counterpartyName.trim();
    if (!trimmedCounterparty) {
      setErrorMessage('Informe o nome da pessoa ou instituição (contraparte).');
      return;
    }

    const parsedCategoryId = categoryId
      ? Number.parseInt(categoryId, 10)
      : null;

    // Edição de empréstimo que já possui parcelas efetivadas: envia apenas metadados permitidos
    if (isEditing && loan && hasEffectiveInstallments) {
      try {
        const payload: LoanPatchIn = {
          counterparty_name: trimmedCounterparty,
          description: description.trim(),
          category_id: parsedCategoryId,
          notes: notes.trim(),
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
      } catch (err) {
        const msg =
          err instanceof ApiError
            ? err.message
            : 'Não foi possível salvar o empréstimo. Tente novamente.';
        setErrorMessage(msg);
      }
      return;
    }

    const principalCents = parseBRLToCents(principalStr);
    if (principalCents <= 0) {
      setErrorMessage('O valor solicitado deve ser maior que zero.');
      return;
    }

    const parsedInterest = parsePercentToBps(interestStr);
    if (parsedInterest === 'invalid') {
      setErrorMessage('Informe uma taxa de CET válida (0% ou maior).');
      return;
    }

    const installmentsCount = Number.parseInt(installmentsStr, 10);
    if (
      !Number.isFinite(installmentsCount) ||
      installmentsCount < 1 ||
      installmentsCount > 600
    ) {
      setErrorMessage('O total de parcelas deve estar entre 1 e 600.');
      return;
    }

    const startInstallment = Number.parseInt(startInstallmentStr, 10);
    if (
      !Number.isFinite(startInstallment) ||
      startInstallment < 1 ||
      startInstallment > installmentsCount
    ) {
      setErrorMessage(
        `A parcela inicial deve estar entre 1 e ${installmentsCount}.`,
      );
      return;
    }

    const computedSchedule = calculateLoanSchedule({
      principalCents,
      installmentsCount,
      cetMode,
      cetRateBps: parsedInterest,
    });

    const totalExpectedCents =
      totalManuallyEdited && totalExpectedStr.trim()
        ? parseBRLToCents(totalExpectedStr)
        : computedSchedule.totalExpectedCents;

    if (totalExpectedCents < principalCents) {
      setErrorMessage(
        'O total combinado não pode ser menor que o valor solicitado.',
      );
      return;
    }

    if (
      isEditing &&
      loan &&
      !loan.has_materialized_installments &&
      totalExpectedCents < loan.paid_cents
    ) {
      setErrorMessage(
        'O total combinado não pode ser menor que o valor já pago/recebido.',
      );
      return;
    }

    if (!startDate) {
      setErrorMessage('Informe a data de início.');
      return;
    }

    const parsedAccountId = accountId ? Number.parseInt(accountId, 10) : null;

    try {
      if (isEditing && loan) {
        const hadInterest = loan.interest_rate_bps !== null;
        const hadDueDate = Boolean(loan.due_date);

        const payload: LoanPatchIn = {
          direction,
          counterparty_name: trimmedCounterparty,
          description: description.trim(),
          principal_cents: principalCents,
          cet_mode: cetMode,
          total_expected_cents: totalExpectedCents,
          start_date: startDate,
          installments_count: installmentsCount,
          start_installment: startInstallment,
          account_id: parsedAccountId,
          category_id: parsedAccountId !== null ? parsedCategoryId : null,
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
          cet_mode: cetMode,
          interest_rate_bps: parsedInterest,
          total_expected_cents: isManualOverrideActive
            ? totalExpectedCents
            : null,
          start_date: startDate,
          due_date: dueDate || null,
          installments_count: installmentsCount,
          start_installment: startInstallment,
          account_id: parsedAccountId,
          category_id: parsedAccountId !== null ? parsedCategoryId : null,
          notes: notes.trim(),
        };

        const created = await createMutation.mutateAsync(payload);
        toast.success(
          'Empréstimo cadastrado',
          created.has_materialized_installments
            ? `${created.generated_installments_count} ${
                created.generated_installments_count === 1
                  ? 'parcela gerada'
                  : 'parcelas geradas'
              } nos Lançamentos para "${created.counterparty_name}".`
            : created.direction === 'lent'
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
          ? 'Atualize dados do empréstimo, CET, conta vinculada, parcelas ou observações.'
          : 'Cadastre empréstimos com cálculo de CET pela Tabela Price e parcelas automáticas nos Lançamentos.'
      }
      className="max-w-2xl"
    >
      <form
        onSubmit={handleSubmit}
        className="max-h-[80vh] space-y-4 overflow-y-auto pr-1"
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

        {hasEffectiveInstallments && (
          <div className="flex items-start gap-2 rounded-xl border border-blue-200/80 bg-blue-50/75 px-3.5 py-2.5 text-xs text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Este empréstimo já possui parcelas efetivadas. Você pode editar
              contraparte, descrição, categoria e observações; valores, conta e
              estrutura de parcelas permanecem bloqueados para preservar o
              extrato.
            </span>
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
              disabled={hasEffectiveInstallments}
              onClick={() => handleDirectionChange('lent')}
              className={cn(
                'flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer',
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
              disabled={hasEffectiveInstallments}
              onClick={() => handleDirectionChange('borrowed')}
              className={cn(
                'flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer',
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
                  : 'Ex.: Banco X, Nubank, Carlos...'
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
              placeholder="Ex.: Empréstimo pessoal, reforma, carro..."
              maxLength={200}
            />
          </div>
        </div>

        {/* Valor solicitado e Total combinado */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="loan-principal">Valor solicitado (R$) *</Label>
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
                placeholder="10.000,00"
                className="pl-9 tabular-nums"
                disabled={hasEffectiveInstallments}
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-1">
              <Label htmlFor="loan-total-expected">
                Total combinado (R$) *
              </Label>
              {showRecalculateButton && (
                <button
                  type="button"
                  onClick={handleRecalculateFromCet}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-700 transition-colors hover:text-cyan-800 dark:text-cyan-300 dark:hover:text-cyan-200 cursor-pointer"
                  title="Recalcular com base no valor solicitado, CET e parcelas"
                >
                  <Calculator className="h-3 w-3" />
                  Recalcular pelo CET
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
                placeholder="Calculado automaticamente"
                className="pl-9 tabular-nums"
                disabled={hasEffectiveInstallments}
                required
              />
            </div>
            {isManualOverrideActive && (
              <p className="text-[11px] text-amber-700 dark:text-amber-300">
                Valor manual do contrato ativo (sobrescreve o cálculo Price).
              </p>
            )}
          </div>
        </div>

        {/* Bloco CET (Custo Efetivo Total) + Prévia Price ao vivo */}
        <div className="space-y-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)]/50 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
              <Percent className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-400" />
              <span>CET (Custo Efetivo Total)</span>
            </div>

            <div
              role="radiogroup"
              aria-label="Periodicidade do CET"
              className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
            >
              <button
                type="button"
                role="radio"
                aria-checked={cetMode === 'monthly'}
                disabled={hasEffectiveInstallments}
                onClick={() => handleCetModeChange('monthly')}
                className={cn(
                  'rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer',
                  cetMode === 'monthly'
                    ? 'bg-cyan-700 text-white dark:bg-cyan-500 dark:text-slate-950'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
                )}
              >
                CET Mensal (% a.m.)
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={cetMode === 'annual'}
                disabled={hasEffectiveInstallments}
                onClick={() => handleCetModeChange('annual')}
                className={cn(
                  'rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer',
                  cetMode === 'annual'
                    ? 'bg-cyan-700 text-white dark:bg-cyan-500 dark:text-slate-950'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
                )}
              >
                CET Anual (% a.a.)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:items-end">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-1">
                <Label htmlFor="loan-interest">
                  {cetMode === 'monthly'
                    ? 'Taxa CET mensal (opcional)'
                    : 'Taxa CET anual (opcional)'}
                </Label>
                {interestStr !== '' && !hasEffectiveInstallments && (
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
                  placeholder={cetMode === 'monthly' ? 'Ex.: 1,99' : 'Ex.: 26,68'}
                  className="pr-14 tabular-nums"
                  disabled={hasEffectiveInstallments}
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                  {cetMode === 'monthly' ? '% a.m.' : '% a.a.'}
                </span>
              </div>
            </div>

            <div className="flex min-h-9 items-center">
              {equivalentRateText ? (
                <Badge
                  variant="secondary"
                  className="gap-1.5 px-2.5 py-1 text-xs font-medium tabular-nums"
                >
                  <Calculator className="h-3 w-3 text-cyan-700 dark:text-cyan-400" />
                  {equivalentRateText}
                </Badge>
              ) : (
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Sem juros? Deixe em branco ou 0% para dividir o valor
                  solicitado igualmente.
                </p>
              )}
            </div>
          </div>

          {principalCentsPreview > 0 && (
            <SubCard className="grid grid-cols-1 gap-2.5 bg-[var(--surface-card)] p-3 sm:grid-cols-3">
              <div className="space-y-0.5">
                <span className="text-[11px] text-[var(--text-secondary)]">
                  Valor da parcela
                  {safeInstallmentsCount > 1
                    ? ` (${safeInstallmentsCount}x)`
                    : ''}
                </span>
                <div>
                  <MoneyValue
                    cents={effectivePreview.installmentCents}
                    size="sm"
                  />
                </div>
              </div>
              <div className="space-y-0.5">
                <span className="text-[11px] text-[var(--text-secondary)]">
                  Total combinado
                </span>
                <div>
                  <MoneyValue
                    cents={effectivePreview.totalExpectedCents}
                    size="sm"
                  />
                </div>
              </div>
              <div className="space-y-0.5">
                <span className="text-[11px] text-[var(--text-secondary)]">
                  Total de juros
                </span>
                <div>
                  <MoneyValue
                    cents={effectivePreview.totalInterestCents}
                    size="sm"
                    tone={
                      effectivePreview.totalInterestCents > 0
                        ? direction === 'lent'
                          ? 'income'
                          : 'expense'
                        : 'muted'
                    }
                  />
                </div>
              </div>
            </SubCard>
          )}
        </div>

        {/* Parcelamento (Total de parcelas + Parcela inicial) */}
        <div className="space-y-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)]/40 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
            <Layers className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-400" />
            <span>Parcelamento e Datas</span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="loan-installments">Total de parcelas *</Label>
              <Input
                id="loan-installments"
                type="number"
                min={1}
                max={600}
                step={1}
                value={installmentsStr}
                onChange={(e) => handleInstallmentsChange(e.target.value)}
                className="tabular-nums"
                disabled={hasEffectiveInstallments}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="loan-start-installment">Parcela inicial *</Label>
              <Input
                id="loan-start-installment"
                type="number"
                min={1}
                max={safeInstallmentsCount}
                step={1}
                value={startInstallmentStr}
                onChange={(e) => setStartInstallmentStr(e.target.value)}
                className="tabular-nums"
                disabled={hasEffectiveInstallments}
                required
              />
            </div>
          </div>

          {installmentSummaryText && (
            <p className="rounded-lg bg-cyan-50/80 px-3 py-2 text-xs text-cyan-800 dark:bg-cyan-950/40 dark:text-cyan-200">
              {installmentSummaryText}
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="loan-start-date">Data de contratação *</Label>
              <Input
                id="loan-start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="dark:[color-scheme:dark]"
                disabled={hasEffectiveInstallments}
                required
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-1">
                <Label htmlFor="loan-due-date">
                  Vencimento da 1ª parcela gerada
                </Label>
                {dueDate && !hasEffectiveInstallments && (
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
                disabled={hasEffectiveInstallments}
              />
              <p className="text-[11px] text-[var(--text-secondary)]">
                {dueDateHint}
              </p>
            </div>
          </div>
        </div>

        {/* Integração com Conta e Categoria Especial */}
        <div className="space-y-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)]/40 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
              <Landmark className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-400" />
              <span>Integração com Lançamentos & Extrato</span>
            </div>

            {hasSelectedAccount && categoryId === '' && (
              <Badge
                variant="secondary"
                className="gap-1.5 px-2 py-0.5 text-[11px] font-medium"
              >
                <CategoryIcon name="🤝" className="h-3.5 w-3.5" />
                <span>Empréstimos (automática)</span>
              </Badge>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="loan-account">
                Conta (para gerar parcelas nos Lançamentos)
              </Label>
              <select
                id="loan-account"
                value={accountId}
                onChange={(e) => {
                  accountDefaultAppliedRef.current = true;
                  setAccountId(e.target.value);
                  if (e.target.value === '') {
                    setCategoryId('');
                  }
                }}
                disabled={hasEffectiveInstallments || hasLegacyManualPayments}
                className={SELECT_CLASS}
              >
                <option value="" className={OPTION_CLASS}>
                  Sem vínculo em conta (apenas controle manual)
                </option>
                {!selectedAccountExists &&
                  loan?.account_id !== null &&
                  loan?.account_id !== undefined &&
                  accountId === String(loan.account_id) && (
                    <option
                      value={String(loan.account_id)}
                      className={OPTION_CLASS}
                    >
                      {loan.account_name ?? `Conta #${loan.account_id}`}{' '}
                      (arquivada)
                    </option>
                  )}
                {accounts.map((acc) => (
                  <option
                    key={acc.id}
                    value={String(acc.id)}
                    className={OPTION_CLASS}
                  >
                    {acc.name}
                    {acc.is_default ? ' (Padrão)' : ''} (
                    {formatMoneyMasked(acc.current_balance_cents, privacyMode)})
                  </option>
                ))}
              </select>
              {hasLegacyManualPayments && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300">
                  Empréstimos com pagamentos manuais registrados não podem ser
                  convertidos em parcelas automáticas.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="loan-category">
                Categoria ({direction === 'lent' ? 'receita' : 'despesa'})
              </Label>
              <select
                id="loan-category"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                disabled={!hasSelectedAccount}
                className={SELECT_CLASS}
              >
                <option value="" className={OPTION_CLASS}>
                  🤝 Empréstimos (categoria especial automática)
                </option>
                {!selectedCategoryExists &&
                  categoryId !== '' &&
                  loan?.category_id !== null &&
                  loan?.category_id !== undefined &&
                  categoryId === String(loan.category_id) && (
                    <option
                      value={String(loan.category_id)}
                      className={OPTION_CLASS}
                    >
                      {loan.category_name ?? `Categoria #${loan.category_id}`}
                    </option>
                  )}
                {flatCategories.map((cat) => (
                  <option
                    key={cat.id}
                    value={String(cat.id)}
                    className={OPTION_CLASS}
                  >
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-slate-200/80 bg-white/75 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-700/80 dark:bg-slate-900/60 dark:text-slate-300">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-700 dark:text-cyan-400" />
            <span>
              {hasSelectedAccount
                ? direction === 'lent'
                  ? 'As parcelas serão criadas como receitas previstas na conta escolhida, aparecendo nos Lançamentos, Projeção 12m e Relatórios.'
                  : 'As parcelas serão criadas como despesas previstas na conta escolhida, aparecendo nos Lançamentos, Projeção 12m e Relatórios.'
                : 'Sem conta vinculada: o empréstimo ficará apenas nesta tela com controle manual de pagamentos.'}
            </span>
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
            placeholder="Combinado de pagamento, número do contrato, chave Pix..."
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
