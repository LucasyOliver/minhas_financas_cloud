import * as React from 'react';
import { CreditCard, Info, Tag } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Label, Switch } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useCreateBudget, useUpdateBudget } from '@/hooks/useBudgets';
import { useCards } from '@/hooks/useCards';
import { useCategories, useTags } from '@/hooks/useCategories';
import { centsToInputString, parseBRLToCents } from '@/lib/currency';
import { cn } from '@/lib/utils';
import type {
  BudgetEvaluatedOut,
  BudgetPeriodType,
  BudgetScope,
  BudgetType,
  DateReference,
} from '@/types/budgets';
import { ApiError } from '@/types/common';

interface BudgetFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  budget: BudgetEvaluatedOut | null;
  defaultBudgetType: BudgetType;
  year: number;
  month: number;
}

const SCOPE_OPTIONS: Array<{ value: BudgetScope; label: string }> = [
  { value: 'general', label: 'Geral' },
  { value: 'category', label: 'Categoria' },
  { value: 'subcategory', label: 'Subcategoria' },
];

const DATE_REFERENCE_OPTIONS: Array<{ value: DateReference; label: string }> = [
  { value: 'due', label: 'Vencimento' },
  { value: 'transaction', label: 'Lançamento' },
  { value: 'effective', label: 'Efetivação' },
];

function formatYearMonth(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function formatYearMonthBR(yearMonth: string): string {
  const parts = yearMonth.split('-');
  if (parts.length !== 2) return yearMonth;
  return `${parts[1]}/${parts[0]}`;
}

function getMonthDateBounds(year: number, month: number): {
  start: string;
  end: string;
} {
  const lastDay = new Date(year, month, 0).getDate();
  const mm = String(month).padStart(2, '0');
  return {
    start: `${year}-${mm}-01`,
    end: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function BudgetFormDialog({
  open,
  onOpenChange,
  budget,
  defaultBudgetType,
  year,
  month,
}: BudgetFormDialogProps) {
  const isEditing = budget !== null;
  const currentYearMonth = formatYearMonth(year, month);
  const createMutation = useCreateBudget();
  const updateMutation = useUpdateBudget();

  const [name, setName] = React.useState('');
  const [nameTouched, setNameTouched] = React.useState(false);
  const [budgetType, setBudgetType] = React.useState<BudgetType>(defaultBudgetType);
  const [scope, setScope] = React.useState<BudgetScope>('category');
  const [categoryId, setCategoryId] = React.useState<string>('');
  const [periodType, setPeriodType] = React.useState<BudgetPeriodType>('monthly');
  const [startMonth, setStartMonth] = React.useState<string>(currentYearMonth);
  const [effectiveFromMonth, setEffectiveFromMonth] =
    React.useState<string>(currentYearMonth);
  const [customStartDate, setCustomStartDate] = React.useState<string>('');
  const [customEndDate, setCustomEndDate] = React.useState<string>('');
  const [limitText, setLimitText] = React.useState<string>('0,00');
  const [dateReference, setDateReference] = React.useState<DateReference>('due');
  const [alertThreshold, setAlertThreshold] = React.useState<string>('80');
  const [includeInForecast, setIncludeInForecast] = React.useState<boolean>(false);
  const [selectedTagIds, setSelectedTagIds] = React.useState<number[]>([]);
  const [selectedCardIds, setSelectedCardIds] = React.useState<number[]>([]);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const { data: categories = [] } = useCategories({
    type: budgetType,
    include_archived: false,
  });
  const { data: tags = [] } = useTags(false);
  const { data: cardsData } = useCards({
    year,
    month,
    include_archived: false,
  });
  const cards = cardsData?.items ?? [];

  const categoriesWithSubcategories = React.useMemo(
    () => categories.filter((cat) => cat.subcategories.length > 0),
    [categories],
  );

  React.useEffect(() => {
    if (!open) return;
    setErrorMessage(null);
    const bounds = getMonthDateBounds(year, month);

    if (budget) {
      setName(budget.name);
      setNameTouched(true);
      setBudgetType(budget.budget_type);
      setScope(budget.scope);
      setCategoryId(budget.category_id !== null ? String(budget.category_id) : '');
      setPeriodType(budget.period_type);
      setStartMonth(currentYearMonth);
      setEffectiveFromMonth(currentYearMonth);
      setCustomStartDate(bounds.start);
      setCustomEndDate(bounds.end);
      setLimitText(centsToInputString(budget.limit_cents));
      setDateReference(budget.date_reference);
      setAlertThreshold(String(budget.alert_threshold_percent));
      setIncludeInForecast(budget.include_in_forecast);
      setSelectedTagIds(budget.tag_ids ?? []);
      setSelectedCardIds(budget.credit_card_ids ?? []);
    } else {
      setName('');
      setNameTouched(false);
      setBudgetType(defaultBudgetType);
      setScope('category');
      setCategoryId('');
      setPeriodType('monthly');
      setStartMonth(currentYearMonth);
      setEffectiveFromMonth(currentYearMonth);
      setCustomStartDate(bounds.start);
      setCustomEndDate(bounds.end);
      setLimitText('0,00');
      setDateReference('due');
      setAlertThreshold('80');
      setIncludeInForecast(false);
      setSelectedTagIds([]);
      setSelectedCardIds([]);
    }
  }, [open, budget, defaultBudgetType, year, month, currentYearMonth]);

  const handleBudgetTypeChange = (nextType: BudgetType) => {
    if (isEditing) return;
    setBudgetType(nextType);
    setCategoryId('');
    if (nextType === 'income') {
      setSelectedCardIds([]);
    }
    if (!nameTouched && scope !== 'general') {
      setName('');
    }
  };

  const handleScopeChange = (nextScope: BudgetScope) => {
    if (isEditing) return;
    setScope(nextScope);
    setCategoryId('');
    if (!nameTouched) {
      setName(nextScope === 'general' ? 'Orçamento geral' : '');
    }
  };

  const handleCategoryChange = (nextCategoryId: string) => {
    setCategoryId(nextCategoryId);
    if (!nameTouched && nextCategoryId) {
      const numericId = Number.parseInt(nextCategoryId, 10);
      if (scope === 'category') {
        const found = categories.find((cat) => cat.id === numericId);
        if (found) setName(found.name);
      } else if (scope === 'subcategory') {
        for (const parent of categories) {
          const foundSub = parent.subcategories.find((sub) => sub.id === numericId);
          if (foundSub) {
            setName(foundSub.name);
            break;
          }
        }
      }
    }
  };

  const toggleTagId = (tagId: number) => {
    setSelectedTagIds((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId],
    );
  };

  const toggleCardId = (cardId: number) => {
    setSelectedCardIds((prev) =>
      prev.includes(cardId) ? prev.filter((id) => id !== cardId) : [...prev, cardId],
    );
  };

  const isPending = createMutation.isPending || updateMutation.isPending;

  const handleSubmit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setErrorMessage(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMessage('Informe um nome para o orçamento.');
      return;
    }

    const limitCents = parseBRLToCents(limitText);
    if (limitCents < 0) {
      setErrorMessage('O valor limite do orçamento não pode ser negativo.');
      return;
    }

    const parsedThreshold = Number.parseInt(alertThreshold, 10);
    if (Number.isNaN(parsedThreshold) || parsedThreshold < 1 || parsedThreshold > 100) {
      setErrorMessage('O percentual de alerta deve estar entre 1% e 100%.');
      return;
    }

    if (!isEditing) {
      if ((scope === 'category' || scope === 'subcategory') && !categoryId) {
        setErrorMessage(
          scope === 'category'
            ? 'Selecione uma categoria para este orçamento.'
            : 'Selecione uma subcategoria para este orçamento.',
        );
        return;
      }

      if (periodType === 'monthly' && !/^\d{4}-\d{2}$/.test(startMonth)) {
        setErrorMessage('Informe um mês de início válido.');
        return;
      }

      if (periodType === 'custom') {
        if (!customStartDate || !customEndDate) {
          setErrorMessage('Informe a data inicial e a data final do período customizado.');
          return;
        }
        if (customStartDate > customEndDate) {
          setErrorMessage('A data inicial não pode ser posterior à data final.');
          return;
        }
      }
    }

    try {
      if (isEditing && budget) {
        await updateMutation.mutateAsync({
          id: budget.id,
          payload: {
            name: trimmedName,
            limit_cents: limitCents,
            effective_from_month:
              budget.period_type === 'monthly'
                ? effectiveFromMonth || currentYearMonth
                : undefined,
            date_reference: dateReference,
            alert_threshold_percent: parsedThreshold,
            include_in_forecast: includeInForecast,
            tag_ids: selectedTagIds,
            credit_card_ids: budget.budget_type === 'expense' ? selectedCardIds : [],
          },
        });
      } else {
        await createMutation.mutateAsync({
          name: trimmedName,
          budget_type: budgetType,
          scope,
          category_id:
            scope === 'general' ? null : Number.parseInt(categoryId, 10),
          period_type: periodType,
          start_month: periodType === 'monthly' ? startMonth : null,
          custom_start_date: periodType === 'custom' ? customStartDate : null,
          custom_end_date: periodType === 'custom' ? customEndDate : null,
          limit_cents: limitCents,
          date_reference: dateReference,
          alert_threshold_percent: parsedThreshold,
          include_in_forecast: includeInForecast,
          tag_ids: selectedTagIds,
          credit_card_ids: budgetType === 'expense' ? selectedCardIds : [],
        });
      }
      onOpenChange(false);
    } catch (error) {
      if (error instanceof ApiError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage('Não foi possível salvar o orçamento. Tente novamente.');
      }
    }
  };

  const handleFormKeyDown = (event: React.KeyboardEvent<HTMLFormElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      void handleSubmit();
    }
  };

  const effectiveMonthDisplay = formatYearMonthBR(
    effectiveFromMonth || currentYearMonth,
  );

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEditing ? 'Editar orçamento' : 'Novo orçamento'}
      description={
        isEditing
          ? 'Ajuste limite, alerta, filtros e regras de cálculo deste orçamento.'
          : 'Defina metas mensais recorrentes ou customizadas para despesas e receitas.'
      }
      className="max-w-xl"
    >
      <form
        onSubmit={handleSubmit}
        onKeyDown={handleFormKeyDown}
        className="max-h-[76vh] space-y-4 overflow-y-auto pr-1"
      >
        {errorMessage && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            {errorMessage}
          </div>
        )}

        {isEditing && budget?.period_type === 'monthly' && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/90 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              Alterações de limite passam a valer a partir de{' '}
              <strong className="font-semibold">{effectiveMonthDisplay}</strong>,
              preservando o histórico anterior.
            </span>
          </div>
        )}

        {/* Tipo + Escopo */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label className="mb-1.5">Tipo</Label>
            <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800/60">
              <button
                type="button"
                disabled={isEditing}
                onClick={() => handleBudgetTypeChange('expense')}
                className={cn(
                  'rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors',
                  isEditing ? 'cursor-not-allowed opacity-70' : 'cursor-pointer',
                  budgetType === 'expense'
                    ? 'bg-red-500 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100',
                )}
              >
                Despesa
              </button>
              <button
                type="button"
                disabled={isEditing}
                onClick={() => handleBudgetTypeChange('income')}
                className={cn(
                  'rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors',
                  isEditing ? 'cursor-not-allowed opacity-70' : 'cursor-pointer',
                  budgetType === 'income'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100',
                )}
              >
                Receita
              </button>
            </div>
          </div>

          <div>
            <Label className="mb-1.5">Escopo</Label>
            <div className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800/60">
              {SCOPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={isEditing}
                  onClick={() => handleScopeChange(opt.value)}
                  className={cn(
                    'rounded-md px-2 py-1.5 text-xs font-medium transition-colors',
                    isEditing ? 'cursor-not-allowed opacity-70' : 'cursor-pointer',
                    scope === opt.value
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Seletor de Categoria / Subcategoria */}
        {!isEditing && scope !== 'general' && (
          <div>
            <Label htmlFor="budget-category" className="mb-1.5">
              {scope === 'category' ? 'Categoria *' : 'Subcategoria *'}
            </Label>
            {scope === 'category' ? (
              <select
                id="budget-category"
                value={categoryId}
                onChange={(e) => handleCategoryChange(e.target.value)}
                required
                className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]"
              >
                <option value="">Selecione uma categoria...</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={String(cat.id)}>
                    {cat.name}
                  </option>
                ))}
              </select>
            ) : (
              <select
                id="budget-category"
                value={categoryId}
                onChange={(e) => handleCategoryChange(e.target.value)}
                required
                className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]"
              >
                <option value="">Selecione uma subcategoria...</option>
                {categoriesWithSubcategories.map((parent) => (
                  <optgroup key={parent.id} label={parent.name}>
                    {parent.subcategories.map((sub) => (
                      <option key={sub.id} value={String(sub.id)}>
                        {sub.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            )}
            {scope === 'subcategory' && categoriesWithSubcategories.length === 0 && (
              <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
                Nenhuma subcategoria ativa encontrada para este tipo. Cadastre em Categorias.
              </p>
            )}
          </div>
        )}

        {/* Nome + Valor limite */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="budget-name" className="mb-1.5">
              Nome do orçamento *
            </Label>
            <Input
              id="budget-name"
              placeholder={
                scope === 'general'
                  ? 'Orçamento geral'
                  : 'Ex.: Alimentação, Delivery...'
              }
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setNameTouched(true);
              }}
              autoFocus
              required
            />
          </div>

          <div>
            <Label htmlFor="budget-limit" className="mb-1.5">
              Valor limite (R$) *
            </Label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400">
                R$
              </span>
              <Input
                id="budget-limit"
                value={limitText}
                onChange={(e) => setLimitText(e.target.value)}
                placeholder="0,00"
                className="pl-9 text-right tabular-nums"
                required
              />
            </div>
          </div>
        </div>

        {/* Periodicidade / Vigência */}
        {!isEditing ? (
          <div className="space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
            <div>
              <Label className="mb-1.5">Periodicidade</Label>
              <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setPeriodType('monthly')}
                  className={cn(
                    'rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                    periodType === 'monthly'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300',
                  )}
                >
                  Mensal recorrente
                </button>
                <button
                  type="button"
                  onClick={() => setPeriodType('custom')}
                  className={cn(
                    'rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                    periodType === 'custom'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300',
                  )}
                >
                  Customizado
                </button>
              </div>
            </div>

            {periodType === 'monthly' ? (
              <div>
                <Label htmlFor="budget-start-month" className="mb-1.5">
                  Mês de início
                </Label>
                <Input
                  id="budget-start-month"
                  type="month"
                  value={startMonth}
                  onChange={(e) => setStartMonth(e.target.value)}
                  required
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="budget-custom-start" className="mb-1.5">
                    Data inicial *
                  </Label>
                  <Input
                    id="budget-custom-start"
                    type="date"
                    value={customStartDate}
                    onChange={(e) => setCustomStartDate(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="budget-custom-end" className="mb-1.5">
                    Data final *
                  </Label>
                  <Input
                    id="budget-custom-end"
                    type="date"
                    value={customEndDate}
                    onChange={(e) => setCustomEndDate(e.target.value)}
                    required
                  />
                </div>
              </div>
            )}
          </div>
        ) : (
          budget?.period_type === 'monthly' && (
            <div>
              <Label htmlFor="budget-effective-month" className="mb-1.5">
                Aplicar novo limite a partir de
              </Label>
              <Input
                id="budget-effective-month"
                type="month"
                value={effectiveFromMonth}
                onChange={(e) => setEffectiveFromMonth(e.target.value)}
              />
            </div>
          )
        )}

        {/* Data de referência + Alerta percentual */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="budget-date-ref" className="mb-1.5">
              Data de referência
            </Label>
            <select
              id="budget-date-ref"
              value={dateReference}
              onChange={(e) => setDateReference(e.target.value as DateReference)}
              className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]"
            >
              {DATE_REFERENCE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <Label htmlFor="budget-alert-threshold" className="mb-1.5">
              Alerta percentual (%)
            </Label>
            <div className="relative">
              <Input
                id="budget-alert-threshold"
                type="number"
                min={1}
                max={100}
                step={1}
                value={alertThreshold}
                onChange={(e) => setAlertThreshold(e.target.value)}
                className="pr-8 text-right tabular-nums"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400">
                %
              </span>
            </div>
          </div>
        </div>

        {/* Switch Considerar no saldo previsto */}
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label
                htmlFor="budget-include-forecast"
                className="text-sm font-medium text-slate-800 dark:text-slate-200"
              >
                Considerar no saldo previsto
              </Label>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Considera o saldo restante deste orçamento na projeção mensal do Dashboard.
              </p>
            </div>
            <Switch
              id="budget-include-forecast"
              checked={includeInForecast}
              onCheckedChange={setIncludeInForecast}
            />
          </div>
        </div>

        {/* Chips opcionais de Tags */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <Label className="inline-flex items-center gap-1.5">
              <Tag className="h-3.5 w-3.5 text-slate-400" />
              Filtrar por Tags (opcional)
            </Label>
            {selectedTagIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedTagIds([])}
                className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
              >
                Limpar ({selectedTagIds.length})
              </button>
            )}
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
                    onClick={() => toggleTagId(tag.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                      selected
                        ? 'border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800',
                    )}
                  >
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: tag.color || '#64748B' }}
                    />
                    {tag.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Chips opcionais de Cartões de crédito (somente para despesas) */}
        {budgetType === 'expense' && (
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <Label className="inline-flex items-center gap-1.5">
                <CreditCard className="h-3.5 w-3.5 text-slate-400" />
                Filtrar por Cartões de crédito (opcional)
              </Label>
              {selectedCardIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedCardIds([])}
                  className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                >
                  Limpar ({selectedCardIds.length})
                </button>
              )}
            </div>
            {cards.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-500">
                Nenhum cartão de crédito ativo neste perfil.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {cards.map((card) => {
                  const selected = selectedCardIds.includes(card.id);
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => toggleCardId(card.id)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                        selected
                          ? 'border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800',
                      )}
                    >
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: card.color || '#7C3AED' }}
                      />
                      {card.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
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
                : 'Criar orçamento'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
