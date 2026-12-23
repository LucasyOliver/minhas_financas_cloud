import * as React from 'react';
import {
  Award,
  Briefcase,
  Car,
  Coffee,
  CreditCard,
  Gamepad2,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  MoreHorizontal,
  PawPrint,
  PiggyBank,
  Plane,
  Receipt,
  Repeat,
  Shirt,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Tag,
  TrendingUp,
  Utensils,
  Wallet,
  Wifi,
  Zap,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useCreateCategory, useUpdateCategory } from '@/hooks/useCategories';
import { cn } from '@/lib/utils';
import type { CategoryOut, CategoryType } from '@/types/categories';
import { ApiError } from '@/types/common';

export const CATEGORY_COLORS = [
  '#EF4444',
  '#F97316',
  '#F59E0B',
  '#EAB308',
  '#22C55E',
  '#10B981',
  '#14B8A6',
  '#06B6D4',
  '#0EA5E9',
  '#2563EB',
  '#6366F1',
  '#8B5CF6',
  '#A855F7',
  '#EC4899',
  '#64748B',
];

export const CATEGORY_ICONS = [
  { id: 'utensils', label: 'Alimentação', Icon: Utensils },
  { id: 'shopping-cart', label: 'Mercado', Icon: ShoppingCart },
  { id: 'shopping-bag', label: 'Compras', Icon: ShoppingBag },
  { id: 'home', label: 'Moradia', Icon: Home },
  { id: 'car', label: 'Transporte', Icon: Car },
  { id: 'heart-pulse', label: 'Saúde', Icon: HeartPulse },
  { id: 'graduation-cap', label: 'Educação', Icon: GraduationCap },
  { id: 'gamepad-2', label: 'Lazer', Icon: Gamepad2 },
  { id: 'shirt', label: 'Vestuário', Icon: Shirt },
  { id: 'plane', label: 'Viagem', Icon: Plane },
  { id: 'zap', label: 'Energia / Contas', Icon: Zap },
  { id: 'wifi', label: 'Internet', Icon: Wifi },
  { id: 'smartphone', label: 'Telefone / Apps', Icon: Smartphone },
  { id: 'coffee', label: 'Café / Delivery', Icon: Coffee },
  { id: 'paw-print', label: 'Pets', Icon: PawPrint },
  { id: 'briefcase', label: 'Salário / Trabalho', Icon: Briefcase },
  { id: 'wallet', label: 'Carteira', Icon: Wallet },
  { id: 'piggy-bank', label: 'Poupança', Icon: PiggyBank },
  { id: 'trending-up', label: 'Investimentos', Icon: TrendingUp },
  { id: 'award', label: 'Bônus / Prêmio', Icon: Award },
  { id: 'gift', label: 'Presentes', Icon: Gift },
  { id: 'credit-card', label: 'Cartão', Icon: CreditCard },
  { id: 'receipt', label: 'Impostos / Taxas', Icon: Receipt },
  { id: 'repeat', label: 'Assinaturas', Icon: Repeat },
  { id: 'tag', label: 'Geral', Icon: Tag },
  { id: 'more-horizontal', label: 'Outros', Icon: MoreHorizontal },
] as const;

export function CategoryIcon({
  name,
  className = 'h-4 w-4',
}: {
  name: string;
  className?: string;
}) {
  const found = CATEGORY_ICONS.find((item) => item.id === name);
  const IconComp = found?.Icon ?? Tag;
  return <IconComp className={className} />;
}

interface CategoryFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  category: CategoryOut | null;
  defaultType: CategoryType;
  defaultParentId?: number | null;
  rootCategories: CategoryOut[];
}

export function CategoryFormDialog({
  open,
  onOpenChange,
  category,
  defaultType,
  defaultParentId = null,
  rootCategories,
}: CategoryFormDialogProps) {
  const isEditing = category !== null;
  const createMutation = useCreateCategory();
  const updateMutation = useUpdateCategory();

  const [name, setName] = React.useState('');
  const [type, setType] = React.useState<CategoryType>(defaultType);
  const [parentId, setParentId] = React.useState<number | null>(defaultParentId);
  const [color, setColor] = React.useState('#2563EB');
  const [icon, setIcon] = React.useState('tag');
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setErrorMessage(null);

    if (category) {
      setName(category.name);
      setType(category.type);
      setParentId(category.parent_id);
      setColor(category.color || '#64748B');
      setIcon(category.icon || 'tag');
    } else {
      const parentCat =
        defaultParentId !== null
          ? rootCategories.find((item) => item.id === defaultParentId) ?? null
          : null;
      setName('');
      setType(parentCat?.type ?? defaultType);
      setParentId(defaultParentId);
      setColor(parentCat?.color ?? (defaultType === 'income' ? '#10B981' : '#EF4444'));
      setIcon(parentCat?.icon ?? (defaultType === 'income' ? 'briefcase' : 'tag'));
    }
  }, [open, category, defaultType, defaultParentId, rootCategories]);

  // Somente categorias raiz ativas do mesmo tipo (máx. 2 níveis)
  const availableParents = React.useMemo(
    () =>
      rootCategories.filter(
        (cat) => cat.parent_id === null && cat.type === type && !cat.is_archived,
      ),
    [rootCategories, type],
  );

  const handleTypeChange = (nextType: CategoryType) => {
    setType(nextType);
    setParentId(null);
  };

  const isPending = createMutation.isPending || updateMutation.isPending;

  const handleSubmit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setErrorMessage(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMessage('Informe o nome da categoria.');
      return;
    }

    try {
      if (isEditing && category) {
        await updateMutation.mutateAsync({
          id: category.id,
          payload: {
            name: trimmedName,
            icon,
            color,
          },
        });
      } else {
        await createMutation.mutateAsync({
          name: trimmedName,
          type,
          parent_id: parentId,
          icon,
          color,
        });
      }
      onOpenChange(false);
    } catch (error) {
      if (error instanceof ApiError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage('Não foi possível salvar a categoria. Tente novamente.');
      }
    }
  };

  const handleFormKeyDown = (event: React.KeyboardEvent<HTMLFormElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      void handleSubmit();
    }
  };

  const dialogTitle = isEditing
    ? category?.parent_id
      ? 'Editar subcategoria'
      : 'Editar categoria'
    : parentId
      ? 'Nova subcategoria'
      : 'Nova categoria';

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={dialogTitle}
      description={
        isEditing
          ? 'Atualize o nome, cor ou ícone da categoria.'
          : 'Organize seus lançamentos com categorias e subcategorias (máx. 2 níveis).'
      }
      className="max-w-lg"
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

        {/* Preview */}
        <div className="flex items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-800/40">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white shadow-xs"
            style={{ backgroundColor: color }}
          >
            <CategoryIcon name={icon} className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
              {name.trim() || 'Pré-visualização da categoria'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {type === 'expense' ? 'Despesa' : 'Receita'}
              {parentId
                ? ` · Subcategoria de ${availableParents.find((p) => p.id === parentId)?.name ?? rootCategories.find((p) => p.id === parentId)?.name ?? ''}`
                : ' · Categoria principal'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="category-name" className="mb-1.5">
              Nome *
            </Label>
            <Input
              id="category-name"
              placeholder="Ex.: Alimentação, Delivery..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
              required
            />
          </div>

          <div>
            <Label className="mb-1.5">Tipo</Label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={isEditing}
                onClick={() => handleTypeChange('expense')}
                className={cn(
                  'h-9 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60',
                  type === 'expense'
                    ? 'border-red-500 bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
                )}
              >
                Despesa
              </button>
              <button
                type="button"
                disabled={isEditing}
                onClick={() => handleTypeChange('income')}
                className={cn(
                  'h-9 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60',
                  type === 'income'
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
                )}
              >
                Receita
              </button>
            </div>
          </div>
        </div>

        {!isEditing && (
          <div>
            <Label htmlFor="category-parent" className="mb-1.5">
              Categoria pai (opcional)
            </Label>
            <select
              id="category-parent"
              value={parentId === null ? '' : String(parentId)}
              onChange={(e) =>
                setParentId(e.target.value ? Number.parseInt(e.target.value, 10) : null)
              }
              className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="">Nenhuma (criar como categoria raiz)</option>
              {availableParents.map((parentCat) => (
                <option key={parentCat.id} value={parentCat.id}>
                  {parentCat.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <Label className="mb-1.5">Cor</Label>
          <div className="flex flex-wrap items-center gap-2">
            {CATEGORY_COLORS.map((swatch) => (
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
          <div className="grid max-h-40 grid-cols-8 gap-1.5 overflow-y-auto rounded-xl border border-slate-200/80 p-2 dark:border-slate-800 sm:grid-cols-9">
            {CATEGORY_ICONS.map(({ id, label, Icon }) => {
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
                      : 'border-transparent text-slate-500 hover:border-slate-200 hover:bg-slate-50 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:bg-slate-800',
                  )}
                >
                  <Icon className="h-4 w-4" />
                </button>
              );
            })}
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
                : 'Criar categoria'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
