import * as React from 'react';
import {
  Bell,
  Calculator,
  CreditCard,
  EyeOff,
  Filter,
  Info,
  LayoutDashboard,
  Percent,
  RotateCcw,
  Sparkles,
  Tag,
} from 'lucide-react';

import { MoneyValue } from '@/components/shared/MoneyValue';
import { useToast } from '@/components/shared/ToastProvider';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Label, Switch } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useCreateBudget, useUpdateBudget } from '@/hooks/useBudgets';
import { useCards } from '@/hooks/useCards';
import { useCategories, useTags } from '@/hooks/useCategories';
import { centsToInputString, parseBRLToCents } from '@/lib/currency';
import { cn } from '@/lib/utils';
import {
  CATEGORY_COLORS,
  CategoryIcon,
} from '@/pages/Categories/CategoryFormDialog';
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

const QUICK_BUDGET_EMOJIS = [
  '🍔',
  '🛒',
  '🏠',
  '🚗',
  '💊',
  '🎬',
  '💳',
  '🛍️',
  '✈️',
  '📚',
  '🐾',
  '💰',
  '📈',
  '🎯',
  '💡',
  '🧾',
] as const;

const SELECT_CLASS =
  'flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]';

const OPTION_CLASS =
  'bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100';

function formatYearMonth(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function formatYearMonthBR(yearMonth: string): string {
  const parts = yearMonth.split('-');
  if (parts.length !== 2) return yearMonth;
  return `${parts[1]}/${parts[0]}`;
}

function formatDateBR(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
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

function bpsToPercentInput(bps: number | null): string {
  if (bps === null || !Number.isFinite(bps)) return '';
  const pct = bps / 100;
  if (Number.isInteger(pct)) return String(pct);
  return String(Number(pct.toFixed(2))).replace('.', ',');
}

function parsePercentInputToBps(raw: string): number | null {
  const cleaned = raw.trim().replace(/%/g, '').replace(/\s/g, '');
  if (!cleaned) return null;
  const normalized = cleaned.replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(normalized)) return null;
  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed)) return null;
  const bps = Math.round(parsed * 100);
  if (bps < 1 || bps > 10000) return null;
  return bps;
}

interface FlagSwitchCardProps {
  id: string;
  icon: React.ReactNode;
  title: string;
  description: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  children?: React.ReactNode;
}

function FlagSwitchCard({
  id,
  icon,
  title,
  description,
  checked,
  onCheckedChange,
  children,
}: FlagSwitchCardProps) {
  return (
    <div
      className={cn(
        'rounded-xl border px-3.5 py-3 transition-colors',
        checked
          ? 'border-blue-200/90 bg-blue-50/40 dark:border-blue-900/60 dark:bg-blue-950/20'
          : 'border-slate-200/80 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-800/35',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white text-slate-500 ring-1 ring-slate-200/80 dark:bg-slate-900 dark:text-slate-400 dark:ring-slate-700/80">
            {icon}
          </span>
          <div className="min-w-0">
            <Label
              htmlFor={id}
              className="cursor-pointer text-xs font-semibold text-slate-800 dark:text-slate-100"
            >
              {title}
            </Label>
            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              {description}
            </p>
          </div>
        </div>
        <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
      </div>
      {children}
    </div>
  );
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
  const { toast } = useToast();

  // Identificação & Escopo
  const [name, setName] = React.useState('');
  const [nameTouched, setNameTouched] = React.useState(false);
  const [budgetType, setBudgetType] =
    React.useState<BudgetType>(defaultBudgetType);
  const [scope, setScope] = React.useState<BudgetScope>('category');
  const [categoryId, setCategoryId] = React.useState<string>('');
  const [customColor, setCustomColor] = React.useState<string>('');
  const [customIcon, setCustomIcon] = React.useState<string>('');

  // Período & Meta
  const [periodType, setPeriodType] =
    React.useState<BudgetPeriodType>('monthly');
  const [startMonth, setStartMonth] = React.useState<string>(currentYearMonth);
  const [effectiveFromMonth, setEffectiveFromMonth] =
    React.useState<string>(currentYearMonth);
  const [customStartDate, setCustomStartDate] = React.useState<string>('');
  const [customEndDate, setCustomEndDate] = React.useState<string>('');
  const [limitText, setLimitText] = React.useState<string>('0,00');
  const [percentageText, setPercentageText] = React.useState<string>('');
  const [dateReference, setDateReference] =
    React.useState<DateReference>('due');

  // 6 Flags + Alerta percentual
  const [isPercentageOfIncome, setIsPercentageOfIncome] =
    React.useState<boolean>(false);
  const [alertEnabled, setAlertEnabled] = React.useState<boolean>(true);
  const [alertThreshold, setAlertThreshold] = React.useState<string>('80');
  const [includeInForecast, setIncludeInForecast] =
    React.useState<boolean>(false);
  const [showOnDashboard, setShowOnDashboard] = React.useState<boolean>(true);
  const [includeIgnoredTransactions, setIncludeIgnoredTransactions] =
    React.useState<boolean>(false);
  const [ignoreInBreakdown, setIgnoreInBreakdown] =
    React.useState<boolean>(false);

  // Filtros opcionais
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
      setCategoryId(
        budget.category_id !== null ? String(budget.category_id) : '',
      );
      setCustomColor(budget.color ?? '');
      setCustomIcon(budget.icon ?? '');
      setPeriodType(budget.period_type);
      setStartMonth(budget.start_month ?? currentYearMonth);
      setEffectiveFromMonth(currentYearMonth);
      setCustomStartDate(budget.custom_start_date ?? bounds.start);
      setCustomEndDate(budget.custom_end_date ?? bounds.end);
      setLimitText(centsToInputString(budget.limit_cents));
      setPercentageText(bpsToPercentInput(budget.percentage_of_income_bps));
      setDateReference(budget.date_reference);
      setIsPercentageOfIncome(budget.is_percentage_of_income);
      setAlertEnabled(budget.alert_enabled);
      setAlertThreshold(String(budget.alert_threshold_percent));
      setIncludeInForecast(budget.include_in_forecast);
      setShowOnDashboard(budget.show_on_dashboard);
      setIncludeIgnoredTransactions(budget.include_ignored_transactions);
      setIgnoreInBreakdown(budget.ignore_in_breakdown);
      setSelectedTagIds(budget.tag_ids ?? []);
      setSelectedCardIds(budget.credit_card_ids ?? []);
    } else {
      setName('');
      setNameTouched(false);
      setBudgetType(defaultBudgetType);
      setScope('category');
      setCategoryId('');
      setCustomColor('');
      setCustomIcon('');
      setPeriodType('monthly');
      setStartMonth(currentYearMonth);
      setEffectiveFromMonth(currentYearMonth);
      setCustomStartDate(bounds.start);
      setCustomEndDate(bounds.end);
      setLimitText('0,00');
      setPercentageText('');
      setDateReference('due');
      setIsPercentageOfIncome(false);
      setAlertEnabled(true);
      setAlertThreshold('80');
      setIncludeInForecast(false);
      setShowOnDashboard(true);
      setIncludeIgnoredTransactions(false);
      setIgnoreInBreakdown(false);
      setSelectedTagIds([]);
      setSelectedCardIds([]);
    }
  }, [open, budget, defaultBudgetType, year, month, currentYearMonth]);

  // Resolve herança de cor/ícone ao vivo para o preview
  const selectedCategoryMeta = React.useMemo(() => {
    if (scope === 'general') return null;
    const numericId = Number.parseInt(categoryId, 10);
    if (!Number.isFinite(numericId)) return null;

    if (scope === 'category') {
      const found = categories.find((cat) => cat.id === numericId);
      if (found) {
        return { name: found.name, color: found.color, icon: found.icon };
      }
    } else if (scope === 'subcategory') {
      for (const parent of categories) {
        const foundSub = parent.subcategories.find(
          (sub) => sub.id === numericId,
        );
        if (foundSub) {
          return {
            name: `${parent.name} / ${foundSub.name}`,
            color: foundSub.color || parent.color,
            icon: foundSub.icon || parent.icon,
          };
        }
      }
    }
    return null;
  }, [categories, categoryId, scope]);

  const fallbackColor =
    selectedCategoryMeta?.color ||
    budget?.category_color ||
    (budgetType === 'income' ? '#10B981' : '#2563EB');

  const fallbackIcon =
    selectedCategoryMeta?.icon || budget?.category_icon || 'piggy-bank';

  const previewColor = customColor.trim() || fallbackColor;
  const previewIcon = customIcon.trim() || fallbackIcon;
  const hasCustomVisual =
    customColor.trim().length > 0 || customIcon.trim().length > 0;

  const parsedPreviewBps = React.useMemo(
    () => parsePercentInputToBps(percentageText),
    [percentageText],
  );

  const estimatedLimitFromIncomeCents = React.useMemo(() => {
    if (
      !isPercentageOfIncome ||
      parsedPreviewBps === null ||
      budget?.income_base_cents === null ||
      budget?.income_base_cents === undefined
    ) {
      return null;
    }
    if (budget.income_base_cents <= 0) return 0;
    return Math.floor(
      (budget.income_base_cents * parsedPreviewBps + 5000) / 10000,
    );
  }, [budget?.income_base_cents, isPercentageOfIncome, parsedPreviewBps]);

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
          const foundSub = parent.subcategories.find(
            (sub) => sub.id === numericId,
          );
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
      prev.includes(tagId)
        ? prev.filter((id) => id !== tagId)
        : [...prev, tagId],
    );
  };

  const toggleCardId = (cardId: number) => {
    setSelectedCardIds((prev) =>
      prev.includes(cardId)
        ? prev.filter((id) => id !== cardId)
        : [...prev, cardId],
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

    const trimmedColor = customColor.trim();
    if (trimmedColor.length > 20) {
      setErrorMessage('A cor personalizada deve ter no máximo 20 caracteres.');
      return;
    }

    const trimmedIcon = customIcon.trim();
    if (trimmedIcon.length > 40) {
      setErrorMessage('O ícone/emoji deve ter no máximo 40 caracteres.');
      return;
    }

    let parsedBps: number | null = null;
    let limitCents = 0;

    if (isPercentageOfIncome) {
      parsedBps = parsePercentInputToBps(percentageText);
      if (parsedBps === null) {
        setErrorMessage(
          'Informe um percentual das receitas válido entre 0,01% e 100%.',
        );
        return;
      }
    } else {
      limitCents = parseBRLToCents(limitText);
      if (limitCents < 0) {
        setErrorMessage('O valor limite do orçamento não pode ser negativo.');
        return;
      }
    }

    const parsedThreshold = Number.parseInt(alertThreshold, 10);
    const resolvedThreshold = alertEnabled
      ? parsedThreshold
      : Number.isNaN(parsedThreshold) ||
          parsedThreshold < 1 ||
          parsedThreshold > 100
        ? (budget?.alert_threshold_percent ?? 80)
        : parsedThreshold;

    if (
      alertEnabled &&
      (Number.isNaN(parsedThreshold) ||
        parsedThreshold < 1 ||
        parsedThreshold > 100)
    ) {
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
        setErrorMessage('Informe um mês de vigência válido.');
        return;
      }

      if (periodType === 'custom') {
        if (!customStartDate || !customEndDate) {
          setErrorMessage(
            'Informe a data inicial e a data final do período personalizado.',
          );
          return;
        }
        if (customStartDate > customEndDate) {
          setErrorMessage(
            'A data inicial não pode ser posterior à data final.',
          );
          return;
        }
      }
    }

    try {
      if (isEditing && budget) {
        await updateMutation.mutateAsync({
          id: budget.id,
          params: { year, month },
          payload: {
            name: trimmedName,
            limit_cents: isPercentageOfIncome ? undefined : limitCents,
            effective_from_month:
              !isPercentageOfIncome && budget.period_type === 'monthly'
                ? effectiveFromMonth || currentYearMonth
                : undefined,
            date_reference: dateReference,
            alert_threshold_percent: resolvedThreshold,
            alert_enabled: alertEnabled,
            include_in_forecast: includeInForecast,
            show_on_dashboard: showOnDashboard,
            is_percentage_of_income: isPercentageOfIncome,
            percentage_of_income_bps: isPercentageOfIncome ? parsedBps : null,
            include_ignored_transactions: includeIgnoredTransactions,
            ignore_in_breakdown: ignoreInBreakdown,
            color: trimmedColor,
            icon: trimmedIcon,
            tag_ids: selectedTagIds,
            credit_card_ids:
              budget.budget_type === 'expense' ? selectedCardIds : [],
          },
        });
        toast.success(
          'Orçamento atualizado',
          `"${trimmedName}" foi salvo com sucesso.`,
        );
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
          limit_cents: isPercentageOfIncome ? null : limitCents,
          date_reference: dateReference,
          alert_threshold_percent: resolvedThreshold,
          alert_enabled: alertEnabled,
          include_in_forecast: includeInForecast,
          show_on_dashboard: showOnDashboard,
          is_percentage_of_income: isPercentageOfIncome,
          percentage_of_income_bps: isPercentageOfIncome ? parsedBps : null,
          include_ignored_transactions: includeIgnoredTransactions,
          ignore_in_breakdown: ignoreInBreakdown,
          color: trimmedColor,
          icon: trimmedIcon,
          tag_ids: selectedTagIds,
          credit_card_ids: budgetType === 'expense' ? selectedCardIds : [],
        });
        toast.success(
          'Orçamento criado',
          `"${trimmedName}" foi adicionado ao seu planejamento.`,
        );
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
          ? 'Ajuste meta, visual, filtros e regras avançadas de cálculo deste orçamento.'
          : 'Configure metas fixas ou percentuais das receitas, alertas e regras de exibição.'
      }
      className="max-w-3xl"
    >
      <form
        onSubmit={handleSubmit}
        onKeyDown={handleFormKeyDown}
        className="flex max-h-[78vh] flex-col"
      >
        <div className="space-y-4 overflow-y-auto pr-1">
          {errorMessage && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {errorMessage}
            </div>
          )}

          {isEditing &&
            budget?.period_type === 'monthly' &&
            !isPercentageOfIncome && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/90 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  Alterações de limite fixo passam a valer a partir de{' '}
                  <strong className="font-semibold">
                    {effectiveMonthDisplay}
                  </strong>
                  , preservando o histórico anterior.
                </span>
              </div>
            )}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* COLUNA ESQUERDA — Identificação, Escopo & Meta */}
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
                <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                  Identificação, Escopo &amp; Meta
                </h3>
              </div>

              {/* Nome + Tipo */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
                <div className="sm:col-span-3">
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

                <div className="sm:col-span-2">
                  <Label className="mb-1.5">Tipo</Label>
                  <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800/60">
                    <button
                      type="button"
                      disabled={isEditing}
                      onClick={() => handleBudgetTypeChange('expense')}
                      className={cn(
                        'rounded-md px-2 py-1.5 text-xs font-medium transition-colors',
                        isEditing
                          ? 'cursor-not-allowed opacity-70'
                          : 'cursor-pointer',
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
                        'rounded-md px-2 py-1.5 text-xs font-medium transition-colors',
                        isEditing
                          ? 'cursor-not-allowed opacity-70'
                          : 'cursor-pointer',
                        budgetType === 'income'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100',
                      )}
                    >
                      Receita
                    </button>
                  </div>
                </div>
              </div>

              {/* Cor e Ícone/Emoji opcional com preview ao vivo */}
              <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/35">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white shadow-xs ring-1 ring-black/5 dark:ring-white/10"
                      style={{ backgroundColor: previewColor }}
                    >
                      <CategoryIcon name={previewIcon} className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                        {name.trim() || 'Cor e ícone (opcional)'}
                      </p>
                      <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {hasCustomVisual
                          ? 'Aparência personalizada'
                          : scope !== 'general' &&
                              (selectedCategoryMeta || budget?.category_id)
                            ? 'Herdando da categoria'
                            : 'Aparência padrão'}
                      </p>
                    </div>
                  </div>

                  {hasCustomVisual && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomColor('');
                        setCustomIcon('');
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                      title="Limpar cor e ícone personalizados para herdar da categoria"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Herdar
                    </button>
                  )}
                </div>

                {/* Paleta compacta de cores */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {CATEGORY_COLORS.map((swatch) => {
                    const isSelected =
                      customColor.toLowerCase() === swatch.toLowerCase();
                    return (
                      <button
                        key={swatch}
                        type="button"
                        onClick={() =>
                          setCustomColor(isSelected ? '' : swatch)
                        }
                        aria-label={`Selecionar cor ${swatch}`}
                        title={
                          isSelected
                            ? 'Clique novamente para herdar da categoria'
                            : `Cor ${swatch}`
                        }
                        className={cn(
                          'h-5 w-5 rounded-full transition-transform cursor-pointer',
                          isSelected
                            ? 'scale-110 ring-2 ring-blue-500 ring-offset-2 dark:ring-offset-slate-900'
                            : 'hover:scale-105',
                        )}
                        style={{ backgroundColor: swatch }}
                      />
                    );
                  })}
                  <label
                    className="relative flex h-5 w-5 items-center justify-center overflow-hidden rounded-full border border-slate-300 bg-white text-[10px] font-semibold text-slate-500 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                    title="Escolher cor personalizada"
                  >
                    <input
                      type="color"
                      value={customColor || previewColor}
                      onChange={(e) => setCustomColor(e.target.value)}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    />
                    +
                  </label>
                </div>

                {/* Emojis rápidos + campo livre */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap gap-1">
                    {QUICK_BUDGET_EMOJIS.map((emoji) => {
                      const isSelected = customIcon.trim() === emoji;
                      return (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => setCustomIcon(isSelected ? '' : emoji)}
                          aria-label={`Selecionar emoji ${emoji}`}
                          className={cn(
                            'flex h-7 w-7 items-center justify-center rounded-md border text-sm transition-colors cursor-pointer',
                            isSelected
                              ? 'border-blue-500 bg-blue-50 ring-1 ring-blue-500/40 dark:border-blue-400 dark:bg-blue-950/60'
                              : 'border-slate-200/80 bg-white hover:bg-slate-100 dark:border-slate-700/80 dark:bg-slate-900 dark:hover:bg-slate-800',
                          )}
                        >
                          {emoji}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Input
                      id="budget-custom-icon"
                      value={customIcon}
                      onChange={(e) => setCustomIcon(e.target.value)}
                      maxLength={40}
                      placeholder="Ou cole um emoji / ícone (vazio = herda da categoria)"
                      className="h-8 text-xs"
                    />
                    {customIcon && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setCustomIcon('')}
                        className="h-8 px-2 text-xs text-slate-500"
                      >
                        Limpar
                      </Button>
                    )}
                  </div>
                </div>
              </div>

              {/* Escopo + Seletor de Categoria / Subcategoria */}
              <div className="space-y-3">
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
                          isEditing
                            ? 'cursor-not-allowed opacity-70'
                            : 'cursor-pointer',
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
                        className={SELECT_CLASS}
                      >
                        <option value="" className={OPTION_CLASS}>
                          Selecione uma categoria...
                        </option>
                        {categories.map((cat) => (
                          <option
                            key={cat.id}
                            value={String(cat.id)}
                            className={OPTION_CLASS}
                          >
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
                        className={SELECT_CLASS}
                      >
                        <option value="" className={OPTION_CLASS}>
                          Selecione uma subcategoria...
                        </option>
                        {categoriesWithSubcategories.map((parent) => (
                          <optgroup
                            key={parent.id}
                            label={parent.name}
                            className={OPTION_CLASS}
                          >
                            {parent.subcategories.map((sub) => (
                              <option
                                key={sub.id}
                                value={String(sub.id)}
                                className={OPTION_CLASS}
                              >
                                {sub.name}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    )}
                    {scope === 'subcategory' &&
                      categoriesWithSubcategories.length === 0 && (
                        <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
                          Nenhuma subcategoria ativa encontrada para este tipo.
                          Cadastre em Categorias.
                        </p>
                      )}
                  </div>
                )}
              </div>

              {/* Meta: Valor fixo R$ OU Percentual das receitas % */}
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/35">
                {isPercentageOfIncome ? (
                  <div className="space-y-1.5">
                    <Label
                      htmlFor="budget-percentage-income"
                      className="flex items-center justify-between"
                    >
                      <span>Percentual das receitas (%) *</span>
                      <span className="text-[10px] font-normal text-blue-600 dark:text-blue-400">
                        0,01% a 100%
                      </span>
                    </Label>
                    <div className="relative">
                      <Input
                        id="budget-percentage-income"
                        type="text"
                        inputMode="decimal"
                        value={percentageText}
                        onChange={(e) => setPercentageText(e.target.value)}
                        placeholder="Ex.: 25 ou 25,5"
                        className="pr-8 text-right tabular-nums"
                        required
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400">
                        %
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Calculado automaticamente sobre as receitas do mês.
                    </p>
                    {estimatedLimitFromIncomeCents !== null &&
                      budget?.income_base_cents !== null &&
                      budget?.income_base_cents !== undefined && (
                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200/70 bg-white/80 px-2.5 py-1.5 text-[11px] text-slate-600 dark:border-blue-900/50 dark:bg-slate-900/70 dark:text-slate-300">
                          <span>
                            Base atual:{' '}
                            <MoneyValue
                              cents={budget.income_base_cents}
                              size="xs"
                              tone="default"
                              className="text-[11px]"
                            />
                          </span>
                          <span>
                            Meta:{' '}
                            <MoneyValue
                              cents={estimatedLimitFromIncomeCents}
                              size="xs"
                              tone="balance"
                              className="text-[11px]"
                            />
                          </span>
                        </div>
                      )}
                  </div>
                ) : (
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
                )}
              </div>

              {/* Período + Vigência + Data de referência */}
              <div className="space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/35">
                {!isEditing ? (
                  <>
                    <div>
                      <Label className="mb-1.5">Período</Label>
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
                          Mensal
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
                          Personalizado
                        </button>
                      </div>
                    </div>

                    {periodType === 'monthly' ? (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <Label
                            htmlFor="budget-start-month"
                            className="mb-1.5"
                          >
                            Vigente a partir de
                          </Label>
                          <Input
                            id="budget-start-month"
                            type="month"
                            value={startMonth}
                            onChange={(e) => setStartMonth(e.target.value)}
                            className="dark:[color-scheme:dark]"
                            required
                          />
                        </div>

                        <div>
                          <Label htmlFor="budget-date-ref" className="mb-1.5">
                            Data de referência
                          </Label>
                          <select
                            id="budget-date-ref"
                            value={dateReference}
                            onChange={(e) =>
                              setDateReference(e.target.value as DateReference)
                            }
                            className={SELECT_CLASS}
                          >
                            {DATE_REFERENCE_OPTIONS.map((opt) => (
                              <option
                                key={opt.value}
                                value={opt.value}
                                className={OPTION_CLASS}
                              >
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <Label
                              htmlFor="budget-custom-start"
                              className="mb-1.5"
                            >
                              Data inicial *
                            </Label>
                            <Input
                              id="budget-custom-start"
                              type="date"
                              value={customStartDate}
                              onChange={(e) =>
                                setCustomStartDate(e.target.value)
                              }
                              className="dark:[color-scheme:dark]"
                              required
                            />
                          </div>
                          <div>
                            <Label
                              htmlFor="budget-custom-end"
                              className="mb-1.5"
                            >
                              Data final *
                            </Label>
                            <Input
                              id="budget-custom-end"
                              type="date"
                              value={customEndDate}
                              onChange={(e) => setCustomEndDate(e.target.value)}
                              className="dark:[color-scheme:dark]"
                              required
                            />
                          </div>
                        </div>

                        <div>
                          <Label htmlFor="budget-date-ref" className="mb-1.5">
                            Data de referência
                          </Label>
                          <select
                            id="budget-date-ref"
                            value={dateReference}
                            onChange={(e) =>
                              setDateReference(e.target.value as DateReference)
                            }
                            className={SELECT_CLASS}
                          >
                            {DATE_REFERENCE_OPTIONS.map((opt) => (
                              <option
                                key={opt.value}
                                value={opt.value}
                                className={OPTION_CLASS}
                              >
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </>
                    )}
                  </>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {budget?.period_type === 'monthly' &&
                    !isPercentageOfIncome ? (
                      <div>
                        <Label
                          htmlFor="budget-effective-month"
                          className="mb-1.5"
                        >
                          Vigente a partir de
                        </Label>
                        <Input
                          id="budget-effective-month"
                          type="month"
                          value={effectiveFromMonth}
                          onChange={(e) =>
                            setEffectiveFromMonth(e.target.value)
                          }
                          className="dark:[color-scheme:dark]"
                        />
                      </div>
                    ) : (
                      <div className="flex flex-col justify-center">
                        <Label className="mb-1">Período</Label>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          {budget?.period_type === 'custom' &&
                          budget.custom_start_date &&
                          budget.custom_end_date
                            ? `${formatDateBR(budget.custom_start_date)} a ${formatDateBR(budget.custom_end_date)}`
                            : `Mensal desde ${formatYearMonthBR(budget?.start_month ?? currentYearMonth)}`}
                        </p>
                      </div>
                    )}

                    <div>
                      <Label htmlFor="budget-date-ref" className="mb-1.5">
                        Data de referência
                      </Label>
                      <select
                        id="budget-date-ref"
                        value={dateReference}
                        onChange={(e) =>
                          setDateReference(e.target.value as DateReference)
                        }
                        className={SELECT_CLASS}
                      >
                        {DATE_REFERENCE_OPTIONS.map((opt) => (
                          <option
                            key={opt.value}
                            value={opt.value}
                            className={OPTION_CLASS}
                          >
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {/* Filtros opcionais: Tags */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <Label className="inline-flex items-center gap-1.5">
                    <Tag className="h-3.5 w-3.5 text-slate-400" />
                    Tags (opcional)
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
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: tag.color || '#64748B' }}
                          />
                          {tag.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Filtros opcionais: Cartões de crédito (somente despesas) */}
              {budgetType === 'expense' && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <Label className="inline-flex items-center gap-1.5">
                      <CreditCard className="h-3.5 w-3.5 text-slate-400" />
                      Cartões de crédito (opcional)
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
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{
                                backgroundColor: card.color || '#7C3AED',
                              }}
                            />
                            {card.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* COLUNA DIREITA — Regras e Flags (6 switches) */}
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
                <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                  Regras e Flags
                </h3>
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 dark:text-slate-500">
                  <Sparkles className="h-3 w-3" />6 controles
                </span>
              </div>

              <div className="space-y-2.5">
                {/* 1. Percentual das receitas */}
                <FlagSwitchCard
                  id="budget-flag-percentage-income"
                  icon={<Percent className="h-3.5 w-3.5" />}
                  title="Percentual das receitas"
                  description="Define a meta como % das receitas mensais em vez de valor fixo."
                  checked={isPercentageOfIncome}
                  onCheckedChange={setIsPercentageOfIncome}
                />

                {/* 2. Receber alerta + Alerta percentual (%) */}
                <FlagSwitchCard
                  id="budget-flag-alert-enabled"
                  icon={<Bell className="h-3.5 w-3.5" />}
                  title="Receber alerta"
                  description="Destaca visualmente quando a utilização atingir o percentual definido."
                  checked={alertEnabled}
                  onCheckedChange={setAlertEnabled}
                >
                  <div
                    className={cn(
                      'mt-2.5 flex items-center justify-between gap-3 border-t border-slate-200/70 pt-2.5 transition-opacity dark:border-slate-700/60',
                      !alertEnabled && 'opacity-50',
                    )}
                  >
                    <Label
                      htmlFor="budget-alert-threshold"
                      className="text-[11px] font-medium text-slate-600 dark:text-slate-300"
                    >
                      Alerta percentual (%)
                    </Label>
                    <div className="relative w-24">
                      <Input
                        id="budget-alert-threshold"
                        type="number"
                        min={1}
                        max={100}
                        step={1}
                        disabled={!alertEnabled}
                        value={alertThreshold}
                        onChange={(e) => setAlertThreshold(e.target.value)}
                        className="h-8 pr-7 text-right text-xs tabular-nums"
                      />
                      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-medium text-slate-400">
                        %
                      </span>
                    </div>
                  </div>
                </FlagSwitchCard>

                {/* 3. Considerar no saldo previsto */}
                <FlagSwitchCard
                  id="budget-include-forecast"
                  icon={<Calculator className="h-3.5 w-3.5" />}
                  title="Considerar no saldo previsto"
                  description="Entra na dedução/projeção do saldo previsto mensal."
                  checked={includeInForecast}
                  onCheckedChange={setIncludeInForecast}
                />

                {/* 4. Exibir na tela de Resumo */}
                <FlagSwitchCard
                  id="budget-flag-show-dashboard"
                  icon={<LayoutDashboard className="h-3.5 w-3.5" />}
                  title="Exibir na tela de Resumo"
                  description="Controla se este orçamento aparece no card de Orçamentos do Dashboard."
                  checked={showOnDashboard}
                  onCheckedChange={setShowOnDashboard}
                />

                {/* 5. Considerar ignoradas nos totais */}
                <FlagSwitchCard
                  id="budget-flag-include-ignored"
                  icon={<Filter className="h-3.5 w-3.5" />}
                  title="Considerar ignoradas nos totais"
                  description="Inclui lançamentos marcados com “Ignorar nos totais” neste orçamento."
                  checked={includeIgnoredTransactions}
                  onCheckedChange={setIncludeIgnoredTransactions}
                />

                {/* 6. Ignorar no detalhamento */}
                <FlagSwitchCard
                  id="budget-flag-ignore-breakdown"
                  icon={<EyeOff className="h-3.5 w-3.5" />}
                  title="Ignorar no detalhamento"
                  description="Omite este orçamento da soma de detalhamento/previsto do saldo."
                  checked={ignoreInBreakdown}
                  onCheckedChange={setIgnoreInBreakdown}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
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
