import * as React from 'react';
import {
  AlertCircle,
  ArrowDownCircle,
  ArrowLeftRight,
  ArrowUpCircle,
  Calendar,
  Check,
  CreditCard,
  ExternalLink,
  FileText,
  Landmark,
  Paperclip,
  Repeat,
  Tag as TagIcon,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

import { transactionsApi } from '@/api/transactions';
import { RecurrenceScopeDialog } from '@/components/transactions/RecurrenceScopeDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label, Switch } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useAccounts } from '@/hooks/useAccounts';
import { useCards } from '@/hooks/useCards';
import { useCategories, useTags } from '@/hooks/useCategories';
import {
  useCreateTransaction,
  useDeleteTransactionAttachment,
  useUpdateTransaction,
  useUploadTransactionAttachment,
} from '@/hooks/useTransactions';
import {
  centsToInputString,
  formatCentsToBRL,
  parseBRLToCents,
} from '@/lib/currency';
import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';
import { ApiError } from '@/types/common';
import type {
  CreateTxType,
  InstallmentAmountMode,
  RecurrenceFrequency,
  RecurrenceScope,
  RecurrenceType,
  TransactionCreateIn,
  TransactionOut,
  TransactionPatchIn,
} from '@/types/transactions';

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const ALLOWED_ATTACHMENT_EXTS = ['pdf', 'png', 'jpg', 'jpeg', 'webp'];

const FREQUENCY_LABELS: Record<RecurrenceFrequency, string> = {
  daily: 'Diária',
  weekly: 'Semanal',
  biweekly: 'Quinzenal',
  monthly: 'Mensal',
  yearly: 'Anual',
};

function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function validateAttachmentFile(file: File): string | null {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!ALLOWED_ATTACHMENT_EXTS.includes(ext)) {
    return 'Formato não suportado. Envie arquivos PDF, PNG, JPG, JPEG ou WEBP.';
  }
  if (file.size > MAX_ATTACHMENT_BYTES) {
    return 'O arquivo ultrapassa o limite máximo de 10 MB.';
  }
  return null;
}

export interface TransactionDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialType?: CreateTxType;
  editingTransaction?: TransactionOut | null;
  duplicateFrom?: TransactionOut | null;
  defaultAccountId?: number | null;
  defaultCardId?: number | null;
  initialUseCreditCard?: boolean;
}

export function TransactionDrawer({
  open,
  onOpenChange,
  initialType = 'expense',
  editingTransaction = null,
  duplicateFrom = null,
  defaultAccountId = null,
  defaultCardId = null,
  initialUseCreditCard = false,
}: TransactionDrawerProps) {
  const { activeProfileId, year, month } = useAppState();
  const isEditing = editingTransaction !== null;
  const isDuplicating = !isEditing && duplicateFrom !== null;

  const createMutation = useCreateTransaction();
  const updateMutation = useUpdateTransaction();
  const uploadAttachmentMutation = useUploadTransactionAttachment();
  const deleteAttachmentMutation = useDeleteTransactionAttachment();

  const { data: accountsData } = useAccounts({
    year,
    month,
    include_archived: false,
  });
  const activeAccounts = accountsData?.items ?? [];

  const { data: cardsData } = useCards({
    year,
    month,
    include_archived: false,
  });
  const activeCards = cardsData?.items ?? [];

  const [txType, setTxType] = React.useState<CreateTxType>(initialType);
  const [useCreditCard, setUseCreditCard] = React.useState<boolean>(
    initialUseCreditCard,
  );
  const [creditCardId, setCreditCardId] = React.useState<string>('');
  const categoryQueryType =
    isEditing && editingTransaction
      ? editingTransaction.type === 'income'
        ? 'income'
        : 'expense'
      : txType === 'income'
        ? 'income'
        : 'expense';

  const { data: categories = [] } = useCategories({
    type: categoryQueryType,
    include_archived: false,
  });
  const { data: tags = [] } = useTags(false);

  // Core form fields
  const [description, setDescription] = React.useState('');
  const [amountText, setAmountText] = React.useState('');
  const [accountId, setAccountId] = React.useState<string>('');
  const [destinationAccountId, setDestinationAccountId] = React.useState<string>('');
  const [categoryId, setCategoryId] = React.useState<string>('');
  const [dateTransaction, setDateTransaction] = React.useState(getTodayISO);
  const [dateDue, setDateDue] = React.useState(getTodayISO);
  const [dateDueTouched, setDateDueTouched] = React.useState(false);
  const [isEffective, setIsEffective] = React.useState(true);
  const [dateEffective, setDateEffective] = React.useState(getTodayISO);
  const [selectedTagIds, setSelectedTagIds] = React.useState<number[]>([]);
  const [notes, setNotes] = React.useState('');
  const [ignoreInTotals, setIgnoreInTotals] = React.useState(false);

  // Recurrence fields (creation only)
  const [recurrenceType, setRecurrenceType] =
    React.useState<RecurrenceType>('variable');
  const [frequency, setFrequency] = React.useState<RecurrenceFrequency>('monthly');
  const [intervalCount, setIntervalCount] = React.useState('1');
  const [endDate, setEndDate] = React.useState('');
  const [totalInstallments, setTotalInstallments] = React.useState('2');
  const [startInstallment, setStartInstallment] = React.useState('1');
  const [amountMode, setAmountMode] =
    React.useState<InstallmentAmountMode>('per_installment');

  // Attachments
  const [pendingFile, setPendingFile] = React.useState<File | null>(null);
  const [hasAttachment, setHasAttachment] = React.useState(false);
  const [attachmentFilename, setAttachmentFilename] = React.useState<string | null>(
    null,
  );
  const [attachmentNotice, setAttachmentNotice] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  // Feedback & Recurrence scope modal
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [scopeDialogOpen, setScopeDialogOpen] = React.useState(false);
  const [pendingPatchPayload, setPendingPatchPayload] =
    React.useState<TransactionPatchIn | null>(null);

  const defaultAccountOption = React.useMemo(() => {
    if (defaultAccountId !== null) {
      const found = activeAccounts.find((a) => a.id === defaultAccountId);
      if (found) return found;
    }
    return activeAccounts.find((a) => a.is_default) ?? activeAccounts[0] ?? null;
  }, [activeAccounts, defaultAccountId]);

  const defaultCardOption = React.useMemo(() => {
    if (defaultCardId !== null) {
      const found = activeCards.find((c) => c.id === defaultCardId);
      if (found) return found;
    }
    return activeCards.find((c) => c.is_default) ?? activeCards[0] ?? null;
  }, [activeCards, defaultCardId]);

  const defaultAccountOptionRef = React.useRef(defaultAccountOption);
  defaultAccountOptionRef.current = defaultAccountOption;
  const defaultCardOptionRef = React.useRef(defaultCardOption);
  defaultCardOptionRef.current = defaultCardOption;

  // Reset form when opening / switching transaction
  React.useEffect(() => {
    if (!open) return;

    setErrorMessage(null);
    setAttachmentNotice(null);
    setPendingFile(null);
    setPendingPatchPayload(null);
    setScopeDialogOpen(false);

    const fallbackAccount = defaultAccountOptionRef.current;
    const fallbackCard = defaultCardOptionRef.current;

    if (editingTransaction) {
      const mappedType: CreateTxType =
        editingTransaction.type === 'income'
          ? 'income'
          : editingTransaction.type === 'transfer'
            ? 'transfer'
            : 'expense';
      setTxType(mappedType);
      setDescription(editingTransaction.description);
      setAmountText(centsToInputString(editingTransaction.amount_cents));
      setAccountId(
        editingTransaction.account_id !== null
          ? String(editingTransaction.account_id)
          : '',
      );
      setUseCreditCard(editingTransaction.credit_card_id !== null);
      setCreditCardId(
        editingTransaction.credit_card_id !== null
          ? String(editingTransaction.credit_card_id)
          : '',
      );
      setDestinationAccountId(
        editingTransaction.destination_account_id !== null
          ? String(editingTransaction.destination_account_id)
          : '',
      );
      setCategoryId(
        editingTransaction.category_id !== null
          ? String(editingTransaction.category_id)
          : '',
      );
      setDateTransaction(editingTransaction.date_transaction);
      setDateDue(editingTransaction.date_due);
      setDateDueTouched(true);
      setIsEffective(editingTransaction.is_effective);
      setDateEffective(
        editingTransaction.date_effective ?? editingTransaction.date_due,
      );
      setSelectedTagIds(editingTransaction.tags.map((t) => t.id));
      setNotes(editingTransaction.notes ?? '');
      setIgnoreInTotals(editingTransaction.ignore_in_totals ?? false);
      setRecurrenceType(editingTransaction.recurrence_type);
      setHasAttachment(editingTransaction.has_attachment);
      setAttachmentFilename(editingTransaction.attachment_filename);
    } else if (duplicateFrom) {
      const today = getTodayISO();
      const mappedType: CreateTxType =
        duplicateFrom.type === 'income'
          ? 'income'
          : duplicateFrom.type === 'transfer'
            ? 'transfer'
            : 'expense';
      const shouldUseCard =
        duplicateFrom.credit_card_id !== null && mappedType !== 'transfer';

      setTxType(mappedType);
      setUseCreditCard(shouldUseCard);
      setCreditCardId(
        duplicateFrom.credit_card_id !== null
          ? String(duplicateFrom.credit_card_id)
          : fallbackCard
            ? String(fallbackCard.id)
            : '',
      );
      setDescription(duplicateFrom.description);
      setAmountText(centsToInputString(duplicateFrom.amount_cents));
      setAccountId(
        duplicateFrom.account_id !== null
          ? String(duplicateFrom.account_id)
          : fallbackAccount
            ? String(fallbackAccount.id)
            : '',
      );
      setDestinationAccountId(
        mappedType === 'transfer' && duplicateFrom.destination_account_id !== null
          ? String(duplicateFrom.destination_account_id)
          : '',
      );
      setCategoryId(
        mappedType !== 'transfer' && duplicateFrom.category_id !== null
          ? String(duplicateFrom.category_id)
          : '',
      );
      setDateTransaction(today);
      setDateDue(today);
      setDateDueTouched(false);
      setIsEffective(!shouldUseCard);
      setDateEffective(today);
      setSelectedTagIds(duplicateFrom.tags.map((t) => t.id));
      setNotes(duplicateFrom.notes ?? '');
      setIgnoreInTotals(duplicateFrom.ignore_in_totals ?? false);
      setRecurrenceType('variable');
      setFrequency('monthly');
      setIntervalCount('1');
      setEndDate('');
      setTotalInstallments('2');
      setStartInstallment('1');
      setAmountMode('per_installment');
      setHasAttachment(false);
      setAttachmentFilename(null);
    } else {
      const today = getTodayISO();
      const shouldUseCard =
        (initialUseCreditCard || defaultCardId !== null) &&
        initialType !== 'transfer';
      setTxType(initialType);
      setUseCreditCard(shouldUseCard);
      setCreditCardId(
        defaultCardId !== null
          ? String(defaultCardId)
          : fallbackCard
            ? String(fallbackCard.id)
            : '',
      );
      setDescription('');
      setAmountText('');
      setAccountId(
        defaultAccountId !== null
          ? String(defaultAccountId)
          : fallbackAccount
            ? String(fallbackAccount.id)
            : '',
      );
      setDestinationAccountId('');
      setCategoryId('');
      setDateTransaction(today);
      setDateDue(today);
      setDateDueTouched(false);
      setIsEffective(!shouldUseCard);
      setDateEffective(today);
      setSelectedTagIds([]);
      setNotes('');
      setIgnoreInTotals(false);
      setRecurrenceType('variable');
      setFrequency('monthly');
      setIntervalCount('1');
      setEndDate('');
      setTotalInstallments('2');
      setStartInstallment('1');
      setAmountMode('per_installment');
      setHasAttachment(false);
      setAttachmentFilename(null);
    }
  }, [
    open,
    editingTransaction,
    duplicateFrom,
    initialType,
    defaultAccountId,
    defaultCardId,
    initialUseCreditCard,
  ]);

  // Auto-fill default account if accounts load after drawer opened in create mode
  React.useEffect(() => {
    if (!open || isEditing || accountId !== '' || !defaultAccountOption) return;
    setAccountId(String(defaultAccountOption.id));
  }, [open, isEditing, accountId, defaultAccountOption]);

  // Auto-fill default card if cards load after drawer opened in create mode
  React.useEffect(() => {
    if (!open || isEditing || creditCardId !== '' || !defaultCardOption) return;
    setCreditCardId(String(defaultCardOption.id));
  }, [open, isEditing, creditCardId, defaultCardOption]);

  const effectiveType = isEditing && editingTransaction ? editingTransaction.type : txType;
  const isTransfer = effectiveType === 'transfer';
  const isInvoicePayment = effectiveType === 'invoice_payment';
  const isCreditCardTx = !isTransfer && !isInvoicePayment && useCreditCard;
  const isRecurringEdit =
    isEditing &&
    editingTransaction !== null &&
    (editingTransaction.recurrence_type === 'fixed' ||
      editingTransaction.recurrence_type === 'installment');

  const handleTypeTabChange = (nextType: CreateTxType) => {
    if (isEditing) return;
    setTxType(nextType);
    setCategoryId('');
    setErrorMessage(null);
    if (nextType === 'transfer') {
      setUseCreditCard(false);
      if (destinationAccountId === accountId) {
        setDestinationAccountId('');
      }
    }
  };

  const handleDateTransactionChange = (nextDate: string) => {
    setDateTransaction(nextDate);
    if (!isEditing && !dateDueTouched) {
      setDateDue(nextDate);
      if (isEffective) {
        setDateEffective(nextDate);
      }
    }
  };

  const handleDateDueChange = (nextDate: string) => {
    setDateDueTouched(true);
    setDateDue(nextDate);
    if (!isEditing && isEffective && !dateEffective) {
      setDateEffective(nextDate);
    }
  };

  const handleToggleEffective = (checked: boolean) => {
    setIsEffective(checked);
    if (checked && !dateEffective) {
      setDateEffective(dateDue || dateTransaction || getTodayISO());
    }
  };

  const toggleTag = (tagId: number) => {
    setSelectedTagIds((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId],
    );
  };

  const handleFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setAttachmentNotice(null);
    setErrorMessage(null);

    const validationError = validateAttachmentFile(file);
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    if (isEditing && editingTransaction) {
      try {
        const updated = await uploadAttachmentMutation.mutateAsync({
          id: editingTransaction.id,
          file,
        });
        setHasAttachment(updated.has_attachment);
        setAttachmentFilename(updated.attachment_filename ?? file.name);
        setAttachmentNotice('Comprovante enviado com sucesso.');
      } catch (err) {
        if (err instanceof ApiError) {
          setErrorMessage(err.message);
        } else {
          setErrorMessage('Não foi possível enviar o comprovante.');
        }
      }
    } else {
      setPendingFile(file);
    }
  };

  const handleRemoveAttachment = async () => {
    setAttachmentNotice(null);
    setErrorMessage(null);

    if (isEditing && editingTransaction) {
      try {
        await deleteAttachmentMutation.mutateAsync(editingTransaction.id);
        setHasAttachment(false);
        setAttachmentFilename(null);
        setAttachmentNotice('Comprovante removido.');
      } catch (err) {
        if (err instanceof ApiError) {
          setErrorMessage(err.message);
        } else {
          setErrorMessage('Não foi possível remover o comprovante.');
        }
      }
    } else {
      setPendingFile(null);
    }
  };

  const parsedAmountCents = parseBRLToCents(amountText);
  const parsedTotalInst = Number.parseInt(totalInstallments, 10);
  const parsedStartInst = Number.parseInt(startInstallment, 10);
  const parsedInterval = Number.parseInt(intervalCount, 10);

  const installmentPreview = React.useMemo(() => {
    if (recurrenceType !== 'installment') return null;
    if (
      !Number.isFinite(parsedTotalInst) ||
      parsedTotalInst < 2 ||
      !Number.isFinite(parsedStartInst) ||
      parsedStartInst < 1 ||
      parsedStartInst > parsedTotalInst
    ) {
      return null;
    }
    const generatedCount = parsedTotalInst - parsedStartInst + 1;
    if (parsedAmountCents <= 0) {
      return `Serão geradas ${generatedCount} ${generatedCount === 1 ? 'parcela' : 'parcelas'} (${parsedStartInst}/${parsedTotalInst} até ${parsedTotalInst}/${parsedTotalInst}).`;
    }
    if (amountMode === 'per_installment') {
      const totalCents = parsedAmountCents * generatedCount;
      return `${generatedCount}x de ${formatCentsToBRL(parsedAmountCents)} (${parsedStartInst}/${parsedTotalInst} até ${parsedTotalInst}/${parsedTotalInst}) · Total gerado: ${formatCentsToBRL(totalCents)}`;
    }
    const perInstApprox = Math.floor(parsedAmountCents / generatedCount);
    return `Valor total ${formatCentsToBRL(parsedAmountCents)} dividido em ${generatedCount} parcelas (${parsedStartInst}/${parsedTotalInst} até ${parsedTotalInst}/${parsedTotalInst}) · ~${formatCentsToBRL(perInstApprox)}/parcela`;
  }, [
    recurrenceType,
    parsedTotalInst,
    parsedStartInst,
    parsedAmountCents,
    amountMode,
  ]);

  const isSubmitting =
    createMutation.isPending ||
    updateMutation.isPending ||
    uploadAttachmentMutation.isPending ||
    deleteAttachmentMutation.isPending;

  const submitForm = React.useCallback(async () => {
    if (isSubmitting) return;
    setErrorMessage(null);
    setAttachmentNotice(null);

    const trimmedDescription = description.trim();
    if (!trimmedDescription) {
      setErrorMessage('Informe a descrição do lançamento.');
      return;
    }

    if (parsedAmountCents <= 0) {
      setErrorMessage('Informe um valor maior que R$ 0,00.');
      return;
    }

    if (!dateTransaction) {
      setErrorMessage('Informe a data do lançamento.');
      return;
    }

    const parsedAccountId = accountId ? Number.parseInt(accountId, 10) : null;
    const parsedCreditCardId = creditCardId
      ? Number.parseInt(creditCardId, 10)
      : null;
    const parsedDestAccountId = destinationAccountId
      ? Number.parseInt(destinationAccountId, 10)
      : null;
    const parsedCategoryId = categoryId ? Number.parseInt(categoryId, 10) : null;

    if (isCreditCardTx && parsedCreditCardId === null) {
      setErrorMessage('Selecione um cartão de crédito.');
      return;
    }

    if (!isCreditCardTx && parsedAccountId === null) {
      setErrorMessage(
        isTransfer ? 'Selecione a conta de origem.' : 'Selecione uma conta.',
      );
      return;
    }

    if (isTransfer) {
      if (parsedDestAccountId === null) {
        setErrorMessage('Selecione a conta de destino.');
        return;
      }
      if (parsedDestAccountId === parsedAccountId) {
        setErrorMessage('A conta de destino deve ser diferente da conta de origem.');
        return;
      }
    } else if (!isInvoicePayment && parsedCategoryId === null) {
      setErrorMessage('Selecione uma categoria.');
      return;
    }

    const resolvedDue = dateDue || dateTransaction;
    const resolvedEffective = isEffective ? dateEffective || resolvedDue : null;

    if (isEditing && editingTransaction) {
      const patchPayload: TransactionPatchIn = {
        description: trimmedDescription,
        amount_cents: parsedAmountCents,
        date_transaction: dateTransaction,
        date_due: isCreditCardTx ? undefined : resolvedDue,
        date_effective: isCreditCardTx ? null : resolvedEffective,
        is_effective: isCreditCardTx ? false : isEffective,
        account_id: isCreditCardTx ? null : parsedAccountId,
        credit_card_id: isCreditCardTx ? parsedCreditCardId : null,
        destination_account_id: isTransfer ? parsedDestAccountId : null,
        category_id: isTransfer || isInvoicePayment ? null : parsedCategoryId,
        tag_ids: selectedTagIds,
        notes: notes.trim() || null,
        ignore_in_totals: ignoreInTotals,
      };

      if (isRecurringEdit) {
        setPendingPatchPayload(patchPayload);
        setScopeDialogOpen(true);
        return;
      }

      try {
        await updateMutation.mutateAsync({
          id: editingTransaction.id,
          payload: patchPayload,
          scope: 'only_this',
        });
        onOpenChange(false);
      } catch (err) {
        if (err instanceof ApiError) {
          setErrorMessage(err.message);
        } else {
          setErrorMessage('Não foi possível atualizar o lançamento.');
        }
      }
      return;
    }

    // Creation flow
    const createPayload: TransactionCreateIn = {
      type: txType,
      description: trimmedDescription,
      amount_cents: parsedAmountCents,
      date_transaction: dateTransaction,
      date_due: isCreditCardTx ? null : resolvedDue,
      date_effective: isCreditCardTx ? null : resolvedEffective,
      is_effective: isCreditCardTx ? false : isEffective,
      account_id: isCreditCardTx ? null : parsedAccountId,
      credit_card_id: isCreditCardTx ? parsedCreditCardId : null,
      destination_account_id: isTransfer ? parsedDestAccountId : null,
      category_id: isTransfer ? null : parsedCategoryId,
      tag_ids: selectedTagIds,
      recurrence_type: recurrenceType,
      notes: notes.trim() || null,
      ignore_in_totals: ignoreInTotals,
    };

    if (recurrenceType === 'fixed') {
      if (!Number.isFinite(parsedInterval) || parsedInterval < 1) {
        setErrorMessage('O intervalo da recorrência fixa deve ser no mínimo 1.');
        return;
      }
      createPayload.recurrence = {
        frequency,
        interval_count: parsedInterval,
        end_date: endDate || null,
      };
    } else if (recurrenceType === 'installment') {
      if (!Number.isFinite(parsedTotalInst) || parsedTotalInst < 2) {
        setErrorMessage('O total de parcelas deve ser no mínimo 2.');
        return;
      }
      if (
        !Number.isFinite(parsedStartInst) ||
        parsedStartInst < 1 ||
        parsedStartInst > parsedTotalInst
      ) {
        setErrorMessage(
          `A parcela inicial deve estar entre 1 e ${parsedTotalInst}.`,
        );
        return;
      }
      createPayload.recurrence = {
        frequency: 'monthly',
        interval_count: 1,
        total_installments: parsedTotalInst,
        start_installment: parsedStartInst,
        amount_mode: amountMode,
      };
    }

    try {
      const created = await createMutation.mutateAsync(createPayload);
      if (pendingFile) {
        try {
          await uploadAttachmentMutation.mutateAsync({
            id: created.id,
            file: pendingFile,
          });
        } catch (uploadErr) {
          const msg =
            uploadErr instanceof ApiError
              ? uploadErr.message
              : 'Falha ao enviar o comprovante.';
          setErrorMessage(
            `Lançamento criado, mas houve erro no anexo: ${msg}`,
          );
          return;
        }
      }
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Não foi possível criar o lançamento. Tente novamente.');
      }
    }
  }, [
    isSubmitting,
    description,
    parsedAmountCents,
    dateTransaction,
    accountId,
    creditCardId,
    destinationAccountId,
    categoryId,
    isCreditCardTx,
    isTransfer,
    isInvoicePayment,
    dateDue,
    isEffective,
    dateEffective,
    isEditing,
    editingTransaction,
    selectedTagIds,
    notes,
    ignoreInTotals,
    isRecurringEdit,
    updateMutation,
    onOpenChange,
    txType,
    recurrenceType,
    parsedInterval,
    frequency,
    endDate,
    parsedTotalInst,
    parsedStartInst,
    amountMode,
    createMutation,
    pendingFile,
    uploadAttachmentMutation,
  ]);

  const handleConfirmScopeEdit = async (scope: RecurrenceScope) => {
    if (!editingTransaction || !pendingPatchPayload) return;
    setErrorMessage(null);
    try {
      await updateMutation.mutateAsync({
        id: editingTransaction.id,
        payload: pendingPatchPayload,
        scope,
      });
      setScopeDialogOpen(false);
      onOpenChange(false);
    } catch (err) {
      setScopeDialogOpen(false);
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Não foi possível atualizar a série recorrente.');
      }
    }
  };

  // Global keyboard shortcuts while drawer is open (Esc + Ctrl/Cmd+Enter)
  React.useEffect(() => {
    if (!open || scopeDialogOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onOpenChange(false);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        void submitForm();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, scopeDialogOpen, onOpenChange, submitForm]);

  const categoryExistsInTree = React.useMemo(() => {
    if (!editingTransaction?.category_id) return true;
    const targetId = editingTransaction.category_id;
    return categories.some(
      (cat) =>
        cat.id === targetId || cat.subcategories.some((sub) => sub.id === targetId),
    );
  }, [categories, editingTransaction]);

  const accountExistsInList = React.useMemo(() => {
    if (!editingTransaction?.account_id) return true;
    return activeAccounts.some((acc) => acc.id === editingTransaction.account_id);
  }, [activeAccounts, editingTransaction]);

  const destAccountExistsInList = React.useMemo(() => {
    if (!editingTransaction?.destination_account_id) return true;
    return activeAccounts.some(
      (acc) => acc.id === editingTransaction.destination_account_id,
    );
  }, [activeAccounts, editingTransaction]);

  if (!open) return null;

  const submitButtonClass =
    effectiveType === 'expense'
      ? 'bg-red-600 text-white hover:bg-red-700'
      : effectiveType === 'income'
        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
        : 'bg-blue-600 text-white hover:bg-blue-700';

  const attachmentDownloadUrl =
    isEditing && editingTransaction
      ? transactionsApi.getAttachmentUrl(editingTransaction.id, activeProfileId)
      : '#';

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[1px] transition-opacity"
        onMouseDown={() => onOpenChange(false)}
        aria-hidden="true"
      />

      {/* Slide-over Panel */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="tx-drawer-title"
        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 px-6 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2
                id="tx-drawer-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                {isEditing
                  ? 'Editar lançamento'
                  : isDuplicating
                    ? 'Duplicar lançamento'
                    : 'Novo lançamento'}
              </h2>
              {isDuplicating && (
                <Badge variant="secondary" className="text-[10px]">
                  Nova cópia
                </Badge>
              )}
              {isEditing && editingTransaction && (
                <Badge
                  variant={
                    effectiveType === 'income'
                      ? 'success'
                      : effectiveType === 'expense' || effectiveType === 'invoice_payment'
                        ? 'destructive'
                        : 'default'
                  }
                >
                  {effectiveType === 'income'
                    ? 'Receita'
                    : effectiveType === 'transfer'
                      ? 'Transferência'
                      : effectiveType === 'invoice_payment'
                        ? 'Pag. fatura'
                        : 'Despesa'}
                </Badge>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {isEditing
                ? 'Atualize os valores, datas, categorias, tags ou comprovante.'
                : isDuplicating
                  ? 'Revise os campos pré-preenchidos e salve como um novo lançamento independente.'
                  : 'Registre receitas, despesas, transferências e recorrências.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
            aria-label="Fechar painel"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form
          id="transaction-drawer-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submitForm();
          }}
          className="flex-1 space-y-5 overflow-y-auto px-6 py-5"
        >
          {errorMessage && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {attachmentNotice && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
              <Check className="h-3.5 w-3.5 shrink-0" />
              <span>{attachmentNotice}</span>
            </div>
          )}

          {/* Type tabs (creation mode) */}
          {!isEditing && (
            <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-100/80 p-1 dark:bg-slate-800/70">
              <button
                type="button"
                onClick={() => handleTypeTabChange('expense')}
                className={cn(
                  'flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all cursor-pointer',
                  txType === 'expense'
                    ? 'bg-red-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
                )}
              >
                <ArrowDownCircle className="h-3.5 w-3.5" />
                Despesa
              </button>
              <button
                type="button"
                onClick={() => handleTypeTabChange('income')}
                className={cn(
                  'flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all cursor-pointer',
                  txType === 'income'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
                )}
              >
                <ArrowUpCircle className="h-3.5 w-3.5" />
                Receita
              </button>
              <button
                type="button"
                onClick={() => handleTypeTabChange('transfer')}
                className={cn(
                  'flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all cursor-pointer',
                  txType === 'transfer'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
                )}
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                Transferência
              </button>
            </div>
          )}

          {/* Recurring series info banner on edit */}
          {isRecurringEdit && editingTransaction && (
            <div className="flex items-center gap-2.5 rounded-xl border border-blue-200/80 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-300">
              <Repeat className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
              <span>
                {editingTransaction.recurrence_type === 'installment' &&
                editingTransaction.installment_number &&
                editingTransaction.installment_total
                  ? `Parcela ${editingTransaction.installment_number}/${editingTransaction.installment_total}. Ao salvar, você poderá escolher o escopo da alteração.`
                  : 'Lançamento fixo recorrente. Ao salvar, você poderá escolher o escopo da alteração.'}
              </span>
            </div>
          )}

          {/* Description & Amount */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="sm:col-span-7">
              <Label htmlFor="tx-description" className="mb-1.5">
                Descrição *
              </Label>
              <Input
                id="tx-description"
                placeholder={
                  isTransfer
                    ? 'Ex.: Transferência para reserva'
                    : effectiveType === 'income'
                      ? 'Ex.: Salário, Freelance...'
                      : 'Ex.: Supermercado, Aluguel...'
                }
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                autoFocus
                required
              />
            </div>

            <div className="sm:col-span-5">
              <Label htmlFor="tx-amount" className="mb-1.5">
                {recurrenceType === 'installment' &&
                !isEditing &&
                amountMode === 'total_divided'
                  ? 'Valor total (R$) *'
                  : 'Valor (R$) *'}
              </Label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400">
                  R$
                </span>
                <Input
                  id="tx-amount"
                  value={amountText}
                  onChange={(e) => setAmountText(e.target.value)}
                  placeholder="0,00"
                  className={cn(
                    'pl-9 text-right font-semibold tabular-nums',
                    effectiveType === 'expense'
                      ? 'text-red-600 dark:text-red-400'
                      : effectiveType === 'income'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-blue-600 dark:text-blue-400',
                  )}
                  required
                />
              </div>
            </div>
          </div>

          {/* Payment Source Toggle (Account vs Credit Card) */}
          {!isTransfer && !isInvoicePayment && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/40">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Meio de pagamento
              </span>
              <div className="inline-flex rounded-lg bg-white p-0.5 shadow-2xs dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => {
                    setUseCreditCard(false);
                    if (!isEditing) setIsEffective(true);
                  }}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                    !isCreditCardTx
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300',
                  )}
                >
                  <Landmark className="h-3.5 w-3.5" />
                  Conta
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUseCreditCard(true);
                    setIsEffective(false);
                  }}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                    isCreditCardTx
                      ? 'bg-violet-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300',
                  )}
                >
                  <CreditCard className="h-3.5 w-3.5" />
                  Cartão de crédito
                </button>
              </div>
            </div>
          )}

          {/* Accounts / Card & Category */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {isCreditCardTx ? (
              <div>
                <Label htmlFor="tx-credit-card" className="mb-1.5">
                  Cartão de crédito *
                </Label>
                <select
                  id="tx-credit-card"
                  value={creditCardId}
                  onChange={(e) => setCreditCardId(e.target.value)}
                  className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]"
                  required
                >
                  <option value="">Selecione um cartão...</option>
                  {activeCards.map((card) => (
                    <option key={card.id} value={String(card.id)}>
                      {card.name}
                      {card.is_default ? ' (Padrão)' : ''}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-violet-600 dark:text-violet-400">
                  Fatura e vencimento calculados automaticamente pelo fechamento.
                </p>
              </div>
            ) : (
              <div>
                <Label htmlFor="tx-account" className="mb-1.5">
                  {isTransfer ? 'Conta de origem *' : 'Conta *'}
                </Label>
                <select
                  id="tx-account"
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]"
                  required
                >
                  <option value="">Selecione uma conta...</option>
                  {!accountExistsInList &&
                    editingTransaction?.account_id !== null &&
                    editingTransaction?.account_id !== undefined && (
                      <option value={String(editingTransaction.account_id)}>
                        {editingTransaction.account_name ?? `Conta #${editingTransaction.account_id}`} (arquivada)
                      </option>
                    )}
                  {activeAccounts.map((acc) => (
                    <option key={acc.id} value={String(acc.id)}>
                      {acc.name}
                      {acc.is_default ? ' (Padrão)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {isTransfer ? (
              <div>
                <Label htmlFor="tx-dest-account" className="mb-1.5">
                  Conta de destino *
                </Label>
                <select
                  id="tx-dest-account"
                  value={destinationAccountId}
                  onChange={(e) => setDestinationAccountId(e.target.value)}
                  className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]"
                  required
                >
                  <option value="">Selecione o destino...</option>
                  {!destAccountExistsInList &&
                    editingTransaction?.destination_account_id !== null &&
                    editingTransaction?.destination_account_id !== undefined && (
                      <option value={String(editingTransaction.destination_account_id)}>
                        {editingTransaction.destination_account_name ??
                          `Conta #${editingTransaction.destination_account_id}`}{' '}
                        (arquivada)
                      </option>
                    )}
                  {activeAccounts
                    .filter((acc) => String(acc.id) !== accountId)
                    .map((acc) => (
                      <option key={acc.id} value={String(acc.id)}>
                        {acc.name}
                      </option>
                    ))}
                </select>
              </div>
            ) : !isInvoicePayment ? (
              <div>
                <Label htmlFor="tx-category" className="mb-1.5">
                  Categoria *
                </Label>
                <select
                  id="tx-category"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]"
                  required
                >
                  <option value="">Selecione uma categoria...</option>
                  {!categoryExistsInTree &&
                    editingTransaction?.category_id !== null &&
                    editingTransaction?.category_id !== undefined && (
                      <option value={String(editingTransaction.category_id)}>
                        {editingTransaction.parent_category_name
                          ? `${editingTransaction.parent_category_name} › ${editingTransaction.category_name}`
                          : editingTransaction.category_name ??
                            `Categoria #${editingTransaction.category_id}`}
                      </option>
                    )}
                  {categories.map((parentCat) => {
                    const activeSubs = parentCat.subcategories.filter(
                      (sub) => !sub.is_archived,
                    );
                    if (activeSubs.length === 0) {
                      return (
                        <option key={parentCat.id} value={String(parentCat.id)}>
                          {parentCat.name}
                        </option>
                      );
                    }
                    return (
                      <optgroup key={parentCat.id} label={parentCat.name}>
                        <option value={String(parentCat.id)}>
                          {parentCat.name} (Geral)
                        </option>
                        {activeSubs.map((sub) => (
                          <option key={sub.id} value={String(sub.id)}>
                            ↳ {sub.name}
                          </option>
                        ))}
                      </optgroup>
                    );
                  })}
                </select>
              </div>
            ) : (
              <div>
                <Label className="mb-1.5">Categoria</Label>
                <div className="flex h-9 items-center rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                  Pagamento de fatura
                </div>
              </div>
            )}
          </div>

          {/* 3 Dates & Effective Switch */}
          <div className="space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-800/30">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <Calendar className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                <span>Datas e situação</span>
              </div>
              <div className="flex items-center gap-2">
                <Label
                  htmlFor="tx-is-effective"
                  className="cursor-pointer select-none text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  {isEffective ? 'Efetivado' : 'Pendente'}
                </Label>
                <Switch
                  id="tx-is-effective"
                  checked={isEffective}
                  onCheckedChange={handleToggleEffective}
                />
              </div>
            </div>

            <div
              className={cn(
                'grid grid-cols-1 gap-3',
                isEffective ? 'sm:grid-cols-3' : 'sm:grid-cols-2',
              )}
            >
              <div>
                <Label htmlFor="tx-date-transaction" className="mb-1">
                  Lançamento *
                </Label>
                <Input
                  id="tx-date-transaction"
                  type="date"
                  value={dateTransaction}
                  onChange={(e) => handleDateTransactionChange(e.target.value)}
                  required
                />
              </div>

              <div>
                <Label htmlFor="tx-date-due" className="mb-1">
                  Vencimento *
                </Label>
                <Input
                  id="tx-date-due"
                  type="date"
                  value={dateDue}
                  onChange={(e) => handleDateDueChange(e.target.value)}
                  required
                />
              </div>

              {isEffective && (
                <div>
                  <Label htmlFor="tx-date-effective" className="mb-1">
                    Efetivação
                  </Label>
                  <Input
                    id="tx-date-effective"
                    type="date"
                    value={dateEffective}
                    onChange={(e) => setDateEffective(e.target.value)}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Recurrence section (creation mode) */}
          {!isEditing && (
            <div className="space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-800/30">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <Repeat className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Recorrência</span>
                </div>
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
                  {(
                    [
                      { value: 'variable', label: 'Variável' },
                      { value: 'fixed', label: 'Fixa' },
                      { value: 'installment', label: 'Parcelada' },
                    ] as const
                  ).map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setRecurrenceType(option.value)}
                      className={cn(
                        'rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                        recurrenceType === option.value
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
                      )}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              {recurrenceType === 'fixed' && (
                <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-3">
                  <div>
                    <Label htmlFor="tx-rec-freq" className="mb-1">
                      Frequência
                    </Label>
                    <select
                      id="tx-rec-freq"
                      value={frequency}
                      onChange={(e) =>
                        setFrequency(e.target.value as RecurrenceFrequency)
                      }
                      className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-900 shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]"
                    >
                      {(Object.keys(FREQUENCY_LABELS) as RecurrenceFrequency[]).map(
                        (freqKey) => (
                          <option key={freqKey} value={freqKey}>
                            {FREQUENCY_LABELS[freqKey]}
                          </option>
                        ),
                      )}
                    </select>
                  </div>

                  <div>
                    <Label htmlFor="tx-rec-interval" className="mb-1">
                      Intervalo
                    </Label>
                    <Input
                      id="tx-rec-interval"
                      type="number"
                      min={1}
                      max={60}
                      value={intervalCount}
                      onChange={(e) => setIntervalCount(e.target.value)}
                    />
                  </div>

                  <div>
                    <Label htmlFor="tx-rec-end" className="mb-1">
                      Data fim (opcional)
                    </Label>
                    <Input
                      id="tx-rec-end"
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                    />
                  </div>
                </div>
              )}

              {recurrenceType === 'installment' && (
                <div className="space-y-3 pt-1">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <Label htmlFor="tx-inst-total" className="mb-1">
                        Total de parcelas
                      </Label>
                      <Input
                        id="tx-inst-total"
                        type="number"
                        min={2}
                        max={360}
                        value={totalInstallments}
                        onChange={(e) => setTotalInstallments(e.target.value)}
                      />
                    </div>

                    <div>
                      <Label htmlFor="tx-inst-start" className="mb-1">
                        Parcela inicial
                      </Label>
                      <Input
                        id="tx-inst-start"
                        type="number"
                        min={1}
                        max={Number.isFinite(parsedTotalInst) ? parsedTotalInst : 360}
                        value={startInstallment}
                        onChange={(e) => setStartInstallment(e.target.value)}
                      />
                    </div>

                    <div>
                      <Label htmlFor="tx-inst-mode" className="mb-1">
                        Modo do valor
                      </Label>
                      <select
                        id="tx-inst-mode"
                        value={amountMode}
                        onChange={(e) =>
                          setAmountMode(e.target.value as InstallmentAmountMode)
                        }
                        className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]"
                      >
                        <option value="per_installment">Valor da parcela</option>
                        <option value="total_divided">Valor total dividido</option>
                      </select>
                    </div>
                  </div>

                  {installmentPreview && (
                    <p className="rounded-lg bg-blue-50/80 px-3 py-2 text-xs text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
                      {installmentPreview}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Tags */}
          <div>
            <div className="mb-1.5 flex items-center gap-1.5">
              <TagIcon className="h-3.5 w-3.5 text-slate-400" />
              <Label>Tags</Label>
            </div>
            {tags.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-500">
                Nenhuma tag cadastrada neste perfil.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {tags.map((tag) => {
                  const selected = selectedTagIds.includes(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => toggleTag(tag.id)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-all cursor-pointer',
                        selected
                          ? 'border-transparent text-white shadow-xs'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800',
                      )}
                      style={
                        selected
                          ? { backgroundColor: tag.color || '#2563EB' }
                          : undefined
                      }
                    >
                      {!selected && (
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{ backgroundColor: tag.color || '#64748B' }}
                        />
                      )}
                      {selected && <Check className="h-3 w-3 shrink-0" />}
                      <span>{tag.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Ignorar nos totais */}
          {!isInvoicePayment && (
            <div className="flex items-start justify-between gap-4 rounded-xl border border-slate-200/80 bg-slate-50/60 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/30">
              <div className="min-w-0">
                <Label
                  htmlFor="tx-ignore-in-totals"
                  className="cursor-pointer select-none text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  Ignorar nos totais
                </Label>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                  Mantém no saldo da conta, mas não soma nos totais/gráficos
                </p>
              </div>
              <div className="pt-0.5">
                <Switch
                  id="tx-ignore-in-totals"
                  checked={ignoreInTotals}
                  onCheckedChange={setIgnoreInTotals}
                />
              </div>
            </div>
          )}

          {/* Notes */}
          <div>
            <Label htmlFor="tx-notes" className="mb-1.5">
              Observações
            </Label>
            <textarea
              id="tx-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Detalhes adicionais, número de pedido, lembretes..."
              className="flex w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs transition-colors placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
          </div>

          {/* Attachment / Comprovante */}
          <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-800/30">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <Paperclip className="h-3.5 w-3.5 text-slate-500" />
                <span>Comprovante / Anexo</span>
              </div>
              <span className="text-[11px] text-slate-400">
                PDF, PNG, JPG, WEBP · máx. 10 MB
              </span>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              onChange={handleFileSelected}
              className="hidden"
            />

            {isEditing ? (
              hasAttachment ? (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-900">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <FileText className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                    <span className="truncate text-xs font-medium text-slate-800 dark:text-slate-200">
                      {attachmentFilename ?? 'comprovante'}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <a
                      href={attachmentDownloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 px-2 text-xs font-medium text-blue-600 hover:bg-blue-50 dark:border-slate-700 dark:text-blue-400 dark:hover:bg-blue-950/40"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Abrir
                    </a>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploadAttachmentMutation.isPending}
                    >
                      Substituir
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="h-7 w-7 text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/40"
                      onClick={() => void handleRemoveAttachment()}
                      disabled={deleteAttachmentMutation.isPending}
                      title="Remover comprovante"
                      aria-label="Remover comprovante"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadAttachmentMutation.isPending}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-white px-4 py-3 text-xs font-medium text-slate-600 transition-colors hover:border-blue-400 hover:bg-blue-50/40 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-blue-600 cursor-pointer disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {uploadAttachmentMutation.isPending
                    ? 'Enviando comprovante...'
                    : 'Anexar comprovante (upload imediato)'}
                </button>
              )
            ) : pendingFile ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-900">
                <div className="flex min-w-0 items-center gap-2.5">
                  <FileText className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-slate-800 dark:text-slate-200">
                      {pendingFile.name}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {formatFileSize(pendingFile.size)} · será enviado ao salvar
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="h-7 w-7 text-slate-400 hover:text-red-600"
                  onClick={() => setPendingFile(null)}
                  title="Remover arquivo"
                  aria-label="Remover arquivo"
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-white px-4 py-3 text-xs font-medium text-slate-600 transition-colors hover:border-blue-400 hover:bg-blue-50/40 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-blue-600 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                Selecionar comprovante para anexar
              </button>
            )}
          </div>
        </form>

        {/* Sticky Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/70 px-6 py-4 dark:border-slate-800 dark:bg-slate-900/80">
          <span className="hidden text-[11px] text-slate-400 sm:inline">
            <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              Ctrl+Enter
            </kbd>{' '}
            para salvar ·{' '}
            <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              Esc
            </kbd>{' '}
            para fechar
          </span>

          <div className="ml-auto flex items-center gap-2">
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
              form="transaction-drawer-form"
              className={submitButtonClass}
              disabled={isSubmitting}
            >
              {isSubmitting
                ? 'Salvando...'
                : isEditing
                  ? 'Salvar alterações'
                  : 'Salvar lançamento'}
            </Button>
          </div>
        </div>
      </aside>

      {/* Recurrence Scope Dialog for editing fixed/installment transactions */}
      {isRecurringEdit && editingTransaction && (
        <RecurrenceScopeDialog
          open={scopeDialogOpen}
          onOpenChange={setScopeDialogOpen}
          mode="edit"
          recurrenceType={editingTransaction.recurrence_type}
          transactionDescription={editingTransaction.description}
          isPending={updateMutation.isPending}
          onConfirm={(scope) => void handleConfirmScopeEdit(scope)}
        />
      )}
    </>
  );
}
