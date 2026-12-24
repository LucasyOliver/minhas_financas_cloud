import * as React from 'react';
import { CreditCard } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Label, Switch } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useAccounts } from '@/hooks/useAccounts';
import { useCreateCard, useUpdateCard } from '@/hooks/useCards';
import { centsToInputString, parseBRLToCents } from '@/lib/currency';
import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';
import type { CardBrand, CardOverviewOut, ClosingMode } from '@/types/cards';
import { ApiError } from '@/types/common';

export const CARD_BRAND_LABELS: Record<CardBrand, string> = {
  mastercard: 'MasterCard',
  visa: 'Visa',
  elo: 'Elo',
  amex: 'Amex',
  hipercard: 'Hipercard',
  other: 'Outro',
};

interface CardInstitutionPreset {
  id: string;
  label: string;
  institution: string | null;
  color: string;
  monogram: string;
  defaultBrand: CardBrand;
}

export const CARD_INSTITUTION_PRESETS: CardInstitutionPreset[] = [
  {
    id: 'nubank',
    label: 'Nubank',
    institution: 'Nubank',
    color: '#820AD1',
    monogram: 'nu',
    defaultBrand: 'mastercard',
  },
  {
    id: 'itau',
    label: 'Itaú',
    institution: 'Itaú',
    color: '#EC7000',
    monogram: 'it',
    defaultBrand: 'mastercard',
  },
  {
    id: 'inter',
    label: 'Inter',
    institution: 'Inter',
    color: '#FF7A00',
    monogram: 'in',
    defaultBrand: 'mastercard',
  },
  {
    id: 'mercadopago',
    label: 'Mercado Pago',
    institution: 'Mercado Pago',
    color: '#009EE3',
    monogram: 'MP',
    defaultBrand: 'mastercard',
  },
  {
    id: 'c6',
    label: 'C6',
    institution: 'C6 Bank',
    color: '#18181B',
    monogram: 'C6',
    defaultBrand: 'mastercard',
  },
  {
    id: 'bradesco',
    label: 'Bradesco',
    institution: 'Bradesco',
    color: '#CC092F',
    monogram: 'BR',
    defaultBrand: 'visa',
  },
  {
    id: 'bb',
    label: 'BB',
    institution: 'Banco do Brasil',
    color: '#CA8A04',
    monogram: 'BB',
    defaultBrand: 'visa',
  },
  {
    id: 'other',
    label: 'Outro',
    institution: null,
    color: '#2563EB',
    monogram: '',
    defaultBrand: 'mastercard',
  },
];

const CARD_COLORS = [
  '#820AD1',
  '#EC7000',
  '#FF7A00',
  '#009EE3',
  '#18181B',
  '#CC092F',
  '#CA8A04',
  '#2563EB',
  '#059669',
  '#475569',
];

export function CardBrandBadge({ brand }: { brand: CardBrand }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
      {brand === 'mastercard' ? (
        <span
          className="inline-flex h-3.5 w-5 items-center justify-center rounded-[3px] bg-slate-100 px-0.5 dark:bg-slate-800"
          aria-hidden="true"
        >
          <span className="h-2.5 w-2.5 rounded-full bg-[#EB001B]" />
          <span className="-ml-1 h-2.5 w-2.5 rounded-full bg-[#F79E1B]/90" />
        </span>
      ) : brand === 'visa' ? (
        <span
          className="inline-flex h-3.5 items-center rounded-[3px] bg-blue-600 px-1 text-[8px] font-extrabold tracking-tight text-white"
          aria-hidden="true"
        >
          VISA
        </span>
      ) : brand === 'elo' ? (
        <span
          className="inline-flex h-3.5 items-center rounded-[3px] bg-slate-900 px-1 text-[8px] font-bold text-amber-400 dark:bg-slate-700"
          aria-hidden="true"
        >
          elo
        </span>
      ) : brand === 'amex' ? (
        <span
          className="inline-flex h-3.5 items-center rounded-[3px] bg-sky-600 px-1 text-[8px] font-bold text-white"
          aria-hidden="true"
        >
          AMEX
        </span>
      ) : brand === 'hipercard' ? (
        <span
          className="inline-flex h-3.5 items-center rounded-[3px] bg-red-700 px-1 text-[8px] font-bold text-white"
          aria-hidden="true"
        >
          HC
        </span>
      ) : (
        <CreditCard className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
      )}
      <span>{CARD_BRAND_LABELS[brand]}</span>
    </span>
  );
}

export function CardInstitutionAvatar({
  name,
  institution,
  color,
  className = 'h-10 w-10',
}: {
  name: string;
  institution?: string | null;
  color: string;
  className?: string;
}) {
  const lookup = `${institution ?? ''} ${name}`.toLowerCase();
  const matched = CARD_INSTITUTION_PRESETS.find(
    (preset) =>
      preset.institution &&
      (lookup.includes(preset.institution.toLowerCase()) ||
        lookup.includes(preset.label.toLowerCase())),
  );

  return (
    <div
      className={cn(
        'flex shrink-0 items-center justify-center rounded-xl text-white shadow-xs select-none',
        className,
      )}
      style={{ backgroundColor: color || '#7C3AED' }}
      aria-hidden="true"
    >
      {matched?.monogram ? (
        <span className="text-sm font-bold tracking-tight">
          {matched.monogram}
        </span>
      ) : (
        <CreditCard className="h-5 w-5" />
      )}
    </div>
  );
}

interface CardFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  card: CardOverviewOut | null;
}

export function CardFormDialog({
  open,
  onOpenChange,
  card,
}: CardFormDialogProps) {
  const isEditing = card !== null;
  const { year, month } = useAppState();
  const { data: accountsData } = useAccounts({
    year,
    month,
    include_archived: false,
  });
  const activeAccounts = accountsData?.items ?? [];

  const createMutation = useCreateCard();
  const updateMutation = useUpdateCard();

  const [selectedPreset, setSelectedPreset] = React.useState<string>('nubank');
  const [name, setName] = React.useState('');
  const [brand, setBrand] = React.useState<CardBrand>('mastercard');
  const [institution, setInstitution] = React.useState('Nubank');
  const [color, setColor] = React.useState('#820AD1');
  const [creditLimitText, setCreditLimitText] = React.useState('5000,00');
  const [defaultAccountId, setDefaultAccountId] = React.useState<string>('');
  const [dueDay, setDueDay] = React.useState<string>('10');
  const [closingMode, setClosingMode] = React.useState<ClosingMode>('days_before_due');
  const [closingDaysBeforeDue, setClosingDaysBeforeDue] = React.useState<string>('7');
  const [closingDay, setClosingDay] = React.useState<string>('3');
  const [isDefault, setIsDefault] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setErrorMessage(null);

    if (card) {
      setName(card.name);
      setBrand(card.brand);
      setInstitution(card.institution ?? '');
      const matched = CARD_INSTITUTION_PRESETS.find(
        (preset) =>
          preset.institution &&
          card.institution &&
          preset.institution.toLowerCase() === card.institution.toLowerCase(),
      );
      setSelectedPreset(matched?.id ?? 'other');
      setColor(card.color || '#7C3AED');
      setCreditLimitText(centsToInputString(card.credit_limit_cents));
      setDefaultAccountId(String(card.default_payment_account_id));
      setDueDay(String(card.due_day));
      setClosingMode(card.closing_mode);
      setClosingDaysBeforeDue(String(card.closing_days_before_due ?? 7));
      setClosingDay(String(card.closing_day ?? Math.max(1, card.due_day - 7)));
      setIsDefault(card.is_default);
    } else {
      const initialPreset = CARD_INSTITUTION_PRESETS[0];
      setSelectedPreset(initialPreset.id);
      setName('');
      setBrand(initialPreset.defaultBrand);
      setInstitution(initialPreset.institution ?? '');
      setColor(initialPreset.color);
      setCreditLimitText('');
      const fallbackAcc =
        activeAccounts.find((acc) => acc.is_default) ?? activeAccounts[0];
      setDefaultAccountId(fallbackAcc ? String(fallbackAcc.id) : '');
      setDueDay('10');
      setClosingMode('days_before_due');
      setClosingDaysBeforeDue('7');
      setClosingDay('3');
      setIsDefault(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, card]);

  React.useEffect(() => {
    if (!open || isEditing || defaultAccountId || activeAccounts.length === 0) {
      return;
    }
    const fallbackAcc =
      activeAccounts.find((acc) => acc.is_default) ?? activeAccounts[0];
    if (fallbackAcc) {
      setDefaultAccountId(String(fallbackAcc.id));
    }
  }, [open, isEditing, defaultAccountId, activeAccounts]);

  const handleSelectPreset = (preset: CardInstitutionPreset) => {
    const prevPreset = CARD_INSTITUTION_PRESETS.find(
      (p) => p.id === selectedPreset,
    );
    setSelectedPreset(preset.id);
    setColor(preset.color);
    setInstitution(preset.institution ?? '');
    if (!isEditing) {
      setBrand(preset.defaultBrand);
      if (
        !name.trim() ||
        (prevPreset?.institution && name.trim() === prevPreset.institution) ||
        (prevPreset?.label && name.trim() === prevPreset.label)
      ) {
        setName(preset.institution ?? '');
      }
    }
  };

  const isPending = createMutation.isPending || updateMutation.isPending;

  const handleSubmit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setErrorMessage(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMessage('Informe o nome do cartão.');
      return;
    }

    const creditLimitCents = parseBRLToCents(creditLimitText);
    if (creditLimitCents <= 0) {
      setErrorMessage('Informe um limite total maior que R$ 0,00.');
      return;
    }

    const parsedAccountId = Number.parseInt(defaultAccountId, 10);
    if (!Number.isFinite(parsedAccountId)) {
      setErrorMessage(
        'Selecione uma conta padrão de pagamento. Cadastre uma conta primeiro se necessário.',
      );
      return;
    }

    const parsedDueDay = Number.parseInt(dueDay, 10);
    if (!Number.isFinite(parsedDueDay) || parsedDueDay < 1 || parsedDueDay > 31) {
      setErrorMessage('O dia de vencimento deve estar entre 1 e 31.');
      return;
    }

    let parsedClosingDays: number | null = null;
    let parsedClosingDay: number | null = null;

    if (closingMode === 'days_before_due') {
      parsedClosingDays = Number.parseInt(closingDaysBeforeDue, 10);
      if (
        !Number.isFinite(parsedClosingDays) ||
        parsedClosingDays < 1 ||
        parsedClosingDays > 28
      ) {
        setErrorMessage(
          'Informe a quantidade de dias antes do vencimento (entre 1 e 28).',
        );
        return;
      }
    } else {
      parsedClosingDay = Number.parseInt(closingDay, 10);
      if (
        !Number.isFinite(parsedClosingDay) ||
        parsedClosingDay < 1 ||
        parsedClosingDay > 31
      ) {
        setErrorMessage('O dia fixo de fechamento deve estar entre 1 e 31.');
        return;
      }
    }

    const trimmedInstitution = institution.trim() || null;

    try {
      if (isEditing && card) {
        await updateMutation.mutateAsync({
          id: card.id,
          payload: {
            name: trimmedName,
            brand,
            institution: trimmedInstitution,
            color,
            credit_limit_cents: creditLimitCents,
            default_payment_account_id: parsedAccountId,
            closing_mode: closingMode,
            closing_days_before_due: parsedClosingDays,
            closing_day: parsedClosingDay,
            due_day: parsedDueDay,
            is_default: isDefault,
          },
        });
      } else {
        await createMutation.mutateAsync({
          name: trimmedName,
          brand,
          institution: trimmedInstitution,
          icon: 'credit-card',
          color,
          credit_limit_cents: creditLimitCents,
          default_payment_account_id: parsedAccountId,
          closing_mode: closingMode,
          closing_days_before_due: parsedClosingDays,
          closing_day: parsedClosingDay,
          due_day: parsedDueDay,
          is_default: isDefault,
        });
      }
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Não foi possível salvar o cartão. Tente novamente.');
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
      title={isEditing ? 'Editar cartão de crédito' : 'Novo cartão de crédito'}
      description={
        isEditing
          ? 'Atualize limite, datas de fechamento/vencimento e conta vinculada.'
          : 'Cadastre um cartão para acompanhar faturas, parcelas e limite disponível.'
      }
      className="max-w-xl"
    >
      <form
        onSubmit={handleSubmit}
        onKeyDown={handleFormKeyDown}
        className="max-h-[78vh] space-y-4 overflow-y-auto pr-1"
      >
        {errorMessage && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            {errorMessage}
          </div>
        )}

        {/* Instituição preset */}
        <div>
          <Label className="mb-2">Instituição (atalhos rápidos)</Label>
          <div className="flex flex-wrap gap-1.5">
            {CARD_INSTITUTION_PRESETS.map((preset) => {
              const active = selectedPreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectPreset(preset)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                    active
                      ? 'border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/50 dark:text-blue-300'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800',
                  )}
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: preset.color }}
                  />
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Nome e Bandeira */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="card-name" className="mb-1.5">
              Nome do cartão *
            </Label>
            <Input
              id="card-name"
              placeholder="Ex.: Nubank, Itaú Black, Inter..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
              required
            />
          </div>

          <div>
            <Label htmlFor="card-brand" className="mb-1.5">
              Bandeira
            </Label>
            <select
              id="card-brand"
              value={brand}
              onChange={(e) => setBrand(e.target.value as CardBrand)}
              className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]"
            >
              {(Object.keys(CARD_BRAND_LABELS) as CardBrand[]).map((key) => (
                <option key={key} value={key}>
                  {CARD_BRAND_LABELS[key]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Limite e Conta padrão */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="card-limit" className="mb-1.5">
              Limite total (R$) *
            </Label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400">
                R$
              </span>
              <Input
                id="card-limit"
                value={creditLimitText}
                onChange={(e) => setCreditLimitText(e.target.value)}
                placeholder="5.000,00"
                className="pl-9 text-right tabular-nums"
                required
              />
            </div>
          </div>

          <div>
            <Label htmlFor="card-account" className="mb-1.5">
              Conta padrão de pagamento *
            </Label>
            <select
              id="card-account"
              value={defaultAccountId}
              onChange={(e) => setDefaultAccountId(e.target.value)}
              className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]"
              required
            >
              {activeAccounts.length === 0 ? (
                <option value="">Nenhuma conta ativa encontrada</option>
              ) : (
                activeAccounts.map((acc) => (
                  <option key={acc.id} value={String(acc.id)}>
                    {acc.name}
                    {acc.is_default ? ' (Padrão)' : ''}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {/* Cor e Instituição */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label className="mb-1.5">Cor do cartão</Label>
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {CARD_COLORS.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  onClick={() => setColor(swatch)}
                  aria-label={`Cor ${swatch}`}
                  className={cn(
                    'h-6 w-6 rounded-full transition-transform cursor-pointer',
                    color.toLowerCase() === swatch.toLowerCase()
                      ? 'scale-110 ring-2 ring-blue-500 ring-offset-2 dark:ring-offset-slate-900'
                      : 'hover:scale-105',
                  )}
                  style={{ backgroundColor: swatch }}
                />
              ))}
              <label
                className="relative flex h-6 w-6 items-center justify-center overflow-hidden rounded-full border border-slate-300 text-[10px] font-semibold text-slate-500 cursor-pointer dark:border-slate-700"
                title="Cor personalizada"
              >
                <input
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
                +
              </label>
            </div>
          </div>

          <div>
            <Label htmlFor="card-institution" className="mb-1.5">
              Instituição
            </Label>
            <Input
              id="card-institution"
              placeholder="Opcional (ex.: Nubank)"
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
            />
          </div>
        </div>

        {/* Fechamento e Vencimento */}
        <div className="space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="card-due-day" className="mb-1.5">
                Dia de vencimento (1–31) *
              </Label>
              <Input
                id="card-due-day"
                type="number"
                min={1}
                max={31}
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
                required
              />
            </div>

            <div>
              <Label className="mb-1.5">Modalidade de fechamento</Label>
              <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-200/70 p-0.5 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setClosingMode('days_before_due')}
                  className={cn(
                    'rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer',
                    closingMode === 'days_before_due'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100',
                  )}
                >
                  Dias antes
                </button>
                <button
                  type="button"
                  onClick={() => setClosingMode('fixed_day')}
                  className={cn(
                    'rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer',
                    closingMode === 'fixed_day'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100',
                  )}
                >
                  Dia fixo do mês
                </button>
              </div>
            </div>
          </div>

          {closingMode === 'days_before_due' ? (
            <div>
              <Label htmlFor="card-closing-days" className="mb-1.5">
                Dias antes do vencimento *
              </Label>
              <Input
                id="card-closing-days"
                type="number"
                min={1}
                max={28}
                value={closingDaysBeforeDue}
                onChange={(e) => setClosingDaysBeforeDue(e.target.value)}
                required
              />
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Padrão: 7 dias. Compras realizadas a partir do dia de fechamento entram na próxima fatura.
              </p>
            </div>
          ) : (
            <div>
              <Label htmlFor="card-closing-day" className="mb-1.5">
                Dia fixo de fechamento (1–31) *
              </Label>
              <Input
                id="card-closing-day"
                type="number"
                min={1}
                max={31}
                value={closingDay}
                onChange={(e) => setClosingDay(e.target.value)}
                required
              />
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Se o dia de fechamento for maior ou igual ao vencimento, ocorre no mês anterior.
              </p>
            </div>
          )}
        </div>

        {/* Cartão padrão */}
        <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
          <div>
            <Label
              htmlFor="card-is-default"
              className="text-sm font-medium text-slate-800 dark:text-slate-200"
            >
              Cartão padrão
            </Label>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pré-selecionado automaticamente ao registrar novas compras no crédito.
            </p>
          </div>
          <Switch
            id="card-is-default"
            checked={isDefault}
            onCheckedChange={setIsDefault}
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isPending}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            disabled={isPending || activeAccounts.length === 0}
          >
            {isPending
              ? 'Salvando...'
              : isEditing
                ? 'Salvar alterações'
                : 'Criar cartão'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
