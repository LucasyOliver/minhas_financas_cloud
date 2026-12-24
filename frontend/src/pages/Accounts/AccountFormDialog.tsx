import * as React from 'react';
import {
  Banknote,
  Briefcase,
  Building2,
  Coins,
  CreditCard,
  Landmark,
  PiggyBank,
  TrendingUp,
  Wallet,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Label, Switch } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useCreateAccount, useUpdateAccount } from '@/hooks/useAccounts';
import { centsToInputString, parseBRLToCents } from '@/lib/currency';
import { cn } from '@/lib/utils';
import type { AccountSummaryOut, AccountType } from '@/types/accounts';
import { ApiError } from '@/types/common';

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  checking: 'Conta corrente',
  savings: 'Poupança',
  wallet: 'Carteira / Dinheiro',
  investment: 'Investimentos',
  other: 'Outro',
};

interface InstitutionPreset {
  id: string;
  label: string;
  institution: string | null;
  color: string;
  icon: string;
  accountType: AccountType;
}

const INSTITUTION_PRESETS: InstitutionPreset[] = [
  { id: 'nubank', label: 'Nubank', institution: 'Nubank', color: '#820AD1', icon: 'landmark', accountType: 'checking' },
  { id: 'itau', label: 'Itaú', institution: 'Itaú', color: '#EC7000', icon: 'landmark', accountType: 'checking' },
  { id: 'inter', label: 'Inter', institution: 'Banco Inter', color: '#FF7A00', icon: 'landmark', accountType: 'checking' },
  { id: 'c6', label: 'C6 Bank', institution: 'C6 Bank', color: '#18181B', icon: 'landmark', accountType: 'checking' },
  { id: 'bb', label: 'Banco do Brasil', institution: 'Banco do Brasil', color: '#CA8A04', icon: 'landmark', accountType: 'checking' },
  { id: 'bradesco', label: 'Bradesco', institution: 'Bradesco', color: '#CC092F', icon: 'landmark', accountType: 'checking' },
  { id: 'santander', label: 'Santander', institution: 'Santander', color: '#DC2626', icon: 'landmark', accountType: 'checking' },
  { id: 'caixa', label: 'Caixa', institution: 'Caixa', color: '#005CA9', icon: 'landmark', accountType: 'savings' },
  { id: 'wallet', label: 'Carteira', institution: 'Carteira', color: '#475569', icon: 'wallet', accountType: 'wallet' },
  { id: 'other', label: 'Outro', institution: null, color: '#2563EB', icon: 'building-2', accountType: 'other' },
];

const ACCOUNT_COLORS = [
  '#820AD1',
  '#EC7000',
  '#FF7A00',
  '#18181B',
  '#CA8A04',
  '#CC092F',
  '#2563EB',
  '#059669',
  '#0891B2',
  '#475569',
];

const ACCOUNT_ICONS = [
  { id: 'landmark', label: 'Banco', Icon: Landmark },
  { id: 'wallet', label: 'Carteira', Icon: Wallet },
  { id: 'piggy-bank', label: 'Poupança', Icon: PiggyBank },
  { id: 'trending-up', label: 'Investimentos', Icon: TrendingUp },
  { id: 'building-2', label: 'Instituição', Icon: Building2 },
  { id: 'banknote', label: 'Dinheiro', Icon: Banknote },
  { id: 'coins', label: 'Moedas', Icon: Coins },
  { id: 'briefcase', label: 'Negócios', Icon: Briefcase },
  { id: 'credit-card', label: 'Cartão', Icon: CreditCard },
] as const;

export function AccountIcon({
  name,
  className = 'h-4 w-4',
}: {
  name: string;
  className?: string;
}) {
  const found = ACCOUNT_ICONS.find((item) => item.id === name);
  const IconComp = found?.Icon ?? Landmark;
  return <IconComp className={className} />;
}

interface AccountFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  account: AccountSummaryOut | null;
}

export function AccountFormDialog({
  open,
  onOpenChange,
  account,
}: AccountFormDialogProps) {
  const isEditing = account !== null;
  const createMutation = useCreateAccount();
  const updateMutation = useUpdateAccount();

  const [name, setName] = React.useState('');
  const [accountType, setAccountType] = React.useState<AccountType>('checking');
  const [institution, setInstitution] = React.useState('');
  const [selectedPreset, setSelectedPreset] = React.useState<string>('other');
  const [color, setColor] = React.useState('#2563EB');
  const [icon, setIcon] = React.useState('landmark');
  const [initialBalanceText, setInitialBalanceText] = React.useState('0,00');
  const [includeInBalance, setIncludeInBalance] = React.useState(true);
  const [isDefault, setIsDefault] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setErrorMessage(null);

    if (account) {
      setName(account.name);
      setAccountType(account.account_type);
      setInstitution(account.institution ?? '');
      const matched = INSTITUTION_PRESETS.find(
        (preset) =>
          preset.institution &&
          account.institution &&
          preset.institution.toLowerCase() === account.institution.toLowerCase(),
      );
      setSelectedPreset(matched?.id ?? 'other');
      setColor(account.color || '#2563EB');
      setIcon(account.icon || 'landmark');
      setInitialBalanceText(centsToInputString(account.initial_balance_cents));
      setIncludeInBalance(account.include_in_balance);
      setIsDefault(account.is_default);
    } else {
      setName('');
      setAccountType('checking');
      setInstitution('');
      setSelectedPreset('other');
      setColor('#2563EB');
      setIcon('landmark');
      setInitialBalanceText('0,00');
      setIncludeInBalance(true);
      setIsDefault(false);
    }
  }, [open, account]);

  const handleSelectPreset = (preset: InstitutionPreset) => {
    const prevPreset = INSTITUTION_PRESETS.find((p) => p.id === selectedPreset);
    setSelectedPreset(preset.id);
    setColor(preset.color);
    setIcon(preset.icon);
    setAccountType(preset.accountType);
    setInstitution(preset.institution ?? '');

    if (
      !isEditing &&
      (!name.trim() || (prevPreset?.institution && name.trim() === prevPreset.institution))
    ) {
      setName(preset.institution ?? '');
    }
  };

  const isPending = createMutation.isPending || updateMutation.isPending;

  const handleSubmit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setErrorMessage(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMessage('Informe um nome para a conta.');
      return;
    }

    const initialBalanceCents = parseBRLToCents(initialBalanceText);
    const trimmedInstitution = institution.trim() || null;

    try {
      if (isEditing && account) {
        await updateMutation.mutateAsync({
          id: account.id,
          payload: {
            name: trimmedName,
            account_type: accountType,
            institution: trimmedInstitution,
            icon,
            color,
            initial_balance_cents: initialBalanceCents,
            include_in_balance: includeInBalance,
            is_default: isDefault,
          },
        });
      } else {
        await createMutation.mutateAsync({
          name: trimmedName,
          account_type: accountType,
          institution: trimmedInstitution,
          icon,
          color,
          initial_balance_cents: initialBalanceCents,
          include_in_balance: includeInBalance,
          is_default: isDefault,
        });
      }
      onOpenChange(false);
    } catch (error) {
      if (error instanceof ApiError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage('Não foi possível salvar a conta. Tente novamente.');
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
      title={isEditing ? 'Editar conta' : 'Nova conta'}
      description={
        isEditing
          ? 'Atualize os dados, cor e configurações de saldo desta conta.'
          : 'Cadastre uma conta bancária, carteira ou reserva para acompanhar seu saldo.'
      }
      className="max-w-xl"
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

        <div>
          <Label className="mb-2">Instituição (atalhos rápidos)</Label>
          <div className="flex flex-wrap gap-1.5">
            {INSTITUTION_PRESETS.map((preset) => {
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
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: preset.color }}
                  />
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="account-name" className="mb-1.5">
              Nome da conta *
            </Label>
            <Input
              id="account-name"
              placeholder="Ex.: Nubank, Itaú, Carteira..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
              required
            />
          </div>

          <div>
            <Label htmlFor="account-type" className="mb-1.5">
              Tipo de conta
            </Label>
            <select
              id="account-type"
              value={accountType}
              onChange={(e) => setAccountType(e.target.value as AccountType)}
              className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]"
            >
              {(Object.keys(ACCOUNT_TYPE_LABELS) as AccountType[]).map((typeKey) => (
                <option key={typeKey} value={typeKey}>
                  {ACCOUNT_TYPE_LABELS[typeKey]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="account-institution" className="mb-1.5">
              Instituição
            </Label>
            <Input
              id="account-institution"
              placeholder="Opcional (ex.: Banco Inter)"
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
            />
          </div>

          <div>
            <Label htmlFor="account-initial-balance" className="mb-1.5">
              Saldo inicial (R$)
            </Label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400">
                R$
              </span>
              <Input
                id="account-initial-balance"
                value={initialBalanceText}
                onChange={(e) => setInitialBalanceText(e.target.value)}
                placeholder="0,00"
                className="pl-9 text-right tabular-nums"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label className="mb-1.5">Cor</Label>
            <div className="flex flex-wrap items-center gap-1.5">
              {ACCOUNT_COLORS.map((swatch) => (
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
            <Label className="mb-1.5">Ícone</Label>
            <div className="flex flex-wrap items-center gap-1.5">
              {ACCOUNT_ICONS.map(({ id, label, Icon }) => {
                const active = icon === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setIcon(id)}
                    title={label}
                    aria-label={label}
                    className={cn(
                      'flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer',
                      active
                        ? 'border-blue-500 bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400'
                        : 'border-slate-200 text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800',
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="account-include-balance" className="text-sm font-medium text-slate-800 dark:text-slate-200">
                Incluir no saldo geral
              </Label>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Desative para reservas/poupança que não devem compor o saldo disponível.
              </p>
            </div>
            <Switch
              id="account-include-balance"
              checked={includeInBalance}
              onCheckedChange={setIncludeInBalance}
            />
          </div>

          <div className="border-t border-slate-200/70 pt-3 dark:border-slate-700/70">
            <div className="flex items-center justify-between gap-4">
              <div>
                <Label htmlFor="account-is-default" className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  Conta padrão
                </Label>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Pré-selecionada automaticamente ao criar novos lançamentos.
                </p>
              </div>
              <Switch
                id="account-is-default"
                checked={isDefault}
                onCheckedChange={setIsDefault}
              />
            </div>
          </div>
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
          <Button type="submit" disabled={isPending}>
            {isPending
              ? 'Salvando...'
              : isEditing
                ? 'Salvar alterações'
                : 'Criar conta'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
