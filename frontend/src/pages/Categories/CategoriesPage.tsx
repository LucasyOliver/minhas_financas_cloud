import * as React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronRight,
  FolderTree,
  Pencil,
  Plus,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';

import { EmptyState } from '@/components/shared/EmptyState';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { PageHeaderAccent } from '@/components/shared/PageHeaderAccent';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Label, Switch } from '@/components/ui/form-controls';
import {
  useArchiveCategory,
  useCategories,
  useDeleteCategory,
} from '@/hooks/useCategories';
import { MONTH_NAMES_PT } from '@/lib/currency';
import { type DomainKey, getDomainTheme } from '@/lib/domainTheme';
import { cn } from '@/lib/utils';
import {
  CategoryFormDialog,
  CategoryIcon,
} from '@/pages/Categories/CategoryFormDialog';
import { useAppState } from '@/stores/appStore';
import type { CategoryOut, CategoryType } from '@/types/categories';
import { ApiError } from '@/types/common';

function withAlphaHex(hex: string, alphaHex: string): string {
  if (/^#[0-9A-Fa-f]{6}$/.test(hex)) {
    return `${hex}${alphaHex}`;
  }
  return hex;
}

export function CategoriesPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { year, month, searchQuery, setSearchQuery } = useAppState();
  const [activeTab, setActiveTab] = React.useState<CategoryType>('expense');
  const [showArchived, setShowArchived] = React.useState(false);
  const [expandedIds, setExpandedIds] = React.useState<Record<number, boolean>>({});

  const [formOpen, setFormOpen] = React.useState(false);
  const [editingCategory, setEditingCategory] = React.useState<CategoryOut | null>(null);
  const [defaultParentId, setDefaultParentId] = React.useState<number | null>(null);

  const [deleteTarget, setDeleteTarget] = React.useState<CategoryOut | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const params = new URLSearchParams(location.search);
    const state = location.state as { openCreate?: boolean } | null;
    if (params.get('new') === '1' || state?.openCreate) {
      setEditingCategory(null);
      setDefaultParentId(null);
      setFormOpen(true);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.pathname, location.search, location.state, navigate]);

  const { data: categories = [], isLoading, isError, error, refetch } = useCategories({
    type: activeTab,
    include_archived: showArchived,
    year,
    month,
  });

  // Carrega todas as raízes ativas para o seletor de categoria pai no diálogo
  const { data: allRootCategories = [] } = useCategories({ include_archived: false });

  const archiveMutation = useArchiveCategory();
  const deleteMutation = useDeleteCategory();

  const normalizedSearch = searchQuery.trim().toLowerCase();

  const filteredCategories = React.useMemo(() => {
    if (!normalizedSearch) return categories;
    return categories.reduce<CategoryOut[]>((acc, cat) => {
      const parentMatches = cat.name.toLowerCase().includes(normalizedSearch);
      const matchingSubs = cat.subcategories.filter((sub) =>
        sub.name.toLowerCase().includes(normalizedSearch),
      );
      if (parentMatches || matchingSubs.length > 0) {
        acc.push({
          ...cat,
          subcategories: parentMatches ? cat.subcategories : matchingSubs,
        });
      }
      return acc;
    }, []);
  }, [categories, normalizedSearch]);

  const toggleExpand = (id: number) => {
    setExpandedIds((prev) => ({
      ...prev,
      [id]: !(prev[id] ?? true),
    }));
  };

  const isExpanded = (id: number) => {
    if (normalizedSearch) return true;
    return expandedIds[id] ?? true;
  };

  const handleOpenCreateRoot = () => {
    setActionError(null);
    setEditingCategory(null);
    setDefaultParentId(null);
    setFormOpen(true);
  };

  const handleOpenCreateSub = (parent: CategoryOut) => {
    setActionError(null);
    setEditingCategory(null);
    setDefaultParentId(parent.id);
    setExpandedIds((prev) => ({ ...prev, [parent.id]: true }));
    setFormOpen(true);
  };

  const handleOpenEdit = (cat: CategoryOut) => {
    setActionError(null);
    setEditingCategory(cat);
    setDefaultParentId(cat.parent_id);
    setFormOpen(true);
  };

  const handleToggleArchive = async (cat: CategoryOut) => {
    setActionError(null);
    try {
      await archiveMutation.mutateAsync(cat.id);
    } catch (err) {
      if (err instanceof ApiError) {
        setActionError(err.message);
      } else {
        setActionError('Não foi possível alterar o status da categoria.');
      }
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setActionError(null);
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      setDeleteTarget(null);
    } catch (err) {
      setDeleteTarget(null);
      if (err instanceof ApiError) {
        if (err.status === 409 || err.code === 'PROTECTED_DELETE') {
          setActionError(
            err.message ||
              `A categoria "${deleteTarget.name}" possui lançamentos ou subcategorias vinculadas e não pode ser excluída. Utilize a opção Arquivar para ocultá-la preservando o histórico.`,
          );
        } else {
          setActionError(err.message);
        }
      } else {
        setActionError('Erro ao excluir a categoria. Tente novamente.');
      }
    }
  };

  const totalSubcategories = filteredCategories.reduce(
    (sum, cat) => sum + cat.subcategories.length,
    0,
  );

  const activeDomain: DomainKey =
    activeTab === 'expense' ? 'expenses' : 'income';
  const theme = getDomainTheme(activeDomain);
  const expensesTheme = getDomainTheme('expenses');
  const incomeTheme = getDomainTheme('income');

  const monthLabel = `${MONTH_NAMES_PT[month - 1] ?? ''} de ${year}`;

  return (
    <div className="flex flex-col gap-4 pb-8">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-stretch gap-3">
          <PageHeaderAccent domain={activeDomain} />
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Categorias
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Hierarquia de até 2 níveis para classificar suas{' '}
              {activeTab === 'expense' ? 'despesas' : 'receitas'} — totais de {monthLabel} ·{' '}
              {filteredCategories.length}{' '}
              {filteredCategories.length === 1 ? 'categoria' : 'categorias'} e {totalSubcategories}{' '}
              {totalSubcategories === 1 ? 'subcategoria' : 'subcategorias'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {normalizedSearch && (
            <Badge variant="secondary" className="gap-1.5 py-1 pr-1.5">
              <span>Busca: &ldquo;{searchQuery.trim()}&rdquo;</span>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="rounded-full p-0.5 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                aria-label="Limpar busca"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}

          <div className="flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3 py-1.5">
            <Switch
              id="toggle-archived-categories"
              checked={showArchived}
              onCheckedChange={setShowArchived}
            />
            <Label
              htmlFor="toggle-archived-categories"
              className="cursor-pointer select-none text-xs text-slate-600 dark:text-slate-300"
            >
              Mostrar arquivadas
            </Label>
          </div>

          <Button onClick={handleOpenCreateRoot} className={theme.cta}>
            <Plus className="h-4 w-4" />
            Nova categoria
          </Button>
        </div>
      </div>

      {/* Abas Despesas / Receitas */}
      <div className="inline-flex w-fit gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] p-1">
        <button
          type="button"
          onClick={() => {
            setActiveTab('expense');
            setActionError(null);
          }}
          className={cn(
            'rounded-lg border px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer',
            activeTab === 'expense'
              ? expensesTheme.pillActive
              : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200',
          )}
        >
          Despesas
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveTab('income');
            setActionError(null);
          }}
          className={cn(
            'rounded-lg border px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer',
            activeTab === 'income'
              ? incomeTheme.pillActive
              : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200',
          )}
        >
          Receitas
        </button>
      </div>

      {/* Alerta de erro (ex.: 409 PROTECTED_DELETE) */}
      {actionError && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="rounded p-1 hover:bg-red-100 dark:hover:bg-red-900/50 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Árvore de categorias */}
      <Card className="overflow-hidden">
        {isError ? (
          <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
            <AlertCircle className="h-8 w-8 text-red-500" />
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Erro ao carregar categorias
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {error instanceof Error ? error.message : 'Verifique a conexão com o servidor local.'}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              Tentar novamente
            </Button>
          </div>
        ) : isLoading ? (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="flex animate-pulse items-center gap-3 px-5 py-4">
                <div className="h-8 w-8 rounded-full bg-slate-200 dark:bg-slate-800" />
                <div className="h-4 w-40 rounded bg-slate-200 dark:bg-slate-800" />
              </div>
            ))}
          </div>
        ) : filteredCategories.length === 0 ? (
          <EmptyState
            domain={activeDomain}
            icon={<FolderTree className="h-5 w-5" />}
            title={
              normalizedSearch
                ? 'Nenhuma categoria encontrada para a busca'
                : `Nenhuma categoria de ${activeTab === 'expense' ? 'despesa' : 'receita'} cadastrada`
            }
            description={
              normalizedSearch
                ? 'Tente outro termo ou limpe o filtro de pesquisa.'
                : 'Crie categorias principais e adicione subcategorias para detalhar seus relatórios.'
            }
            actionLabel={normalizedSearch ? 'Limpar busca' : '+ Nova categoria'}
            onAction={
              normalizedSearch ? () => setSearchQuery('') : handleOpenCreateRoot
            }
          />
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {filteredCategories.map((category) => {
              const hasSubs = category.subcategories.length > 0;
              const expanded = isExpanded(category.id);

              return (
                <div key={category.id}>
                  {/* Linha Categoria Pai */}
                  <div
                    className={cn(
                      'flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40',
                      category.is_archived && 'opacity-60',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => hasSubs && toggleExpand(category.id)}
                        disabled={!hasSubs}
                        className={cn(
                          'flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors',
                          hasSubs
                            ? 'hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200 cursor-pointer'
                            : 'invisible',
                        )}
                        aria-label={expanded ? 'Recolher subcategorias' : 'Expandir subcategorias'}
                      >
                        {expanded ? (
                          <ChevronDown className="h-4 w-4" />
                        ) : (
                          <ChevronRight className="h-4 w-4" />
                        )}
                      </button>

                      <div
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full leading-none text-white shadow-xs ring-1 ring-black/5 dark:ring-white/10"
                        style={{ backgroundColor: category.color || '#64748B' }}
                      >
                        <CategoryIcon name={category.icon} className="h-4 w-4" />
                      </div>

                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {category.name}
                        </span>
                        {hasSubs && (
                          <button
                            type="button"
                            onClick={() => toggleExpand(category.id)}
                            title={
                              expanded
                                ? 'Recolher subcategorias'
                                : 'Expandir subcategorias'
                            }
                            style={{
                              backgroundColor: withAlphaHex(
                                category.color || '#64748B',
                                '1F',
                              ),
                              color: category.color || '#64748B',
                              borderColor: withAlphaHex(
                                category.color || '#64748B',
                                '40',
                              ),
                            }}
                            className="inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-opacity hover:opacity-80 cursor-pointer"
                          >
                            {category.subcategories.length}{' '}
                            {category.subcategories.length === 1 ? 'sub' : 'subs'}
                          </button>
                        )}
                        {category.is_archived && (
                          <Badge variant="outline" className="text-[10px]">
                            Arquivada
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {category.monthly_total_cents !== null &&
                        category.monthly_total_cents !== undefined && (
                          <div
                            className="mr-1 text-right"
                            title={`Total movimentado em ${monthLabel}`}
                          >
                            <MoneyValue
                              cents={category.monthly_total_cents}
                              size="sm"
                              tone={
                                category.monthly_total_cents === 0
                                  ? 'muted'
                                  : activeTab === 'income'
                                    ? 'income'
                                    : 'expense'
                              }
                            />
                          </div>
                        )}

                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            navigate(
                              `/analytics?tab=${activeTab === 'income' ? 'income' : 'expenses'}&categoryId=${category.id}`,
                            )
                          }
                          title="Ver evolução em Gráficos"
                          aria-label={`Ver evolução de ${category.name} em Gráficos`}
                          className="text-xs text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100"
                        >
                          <TrendingUp className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Evolução</span>
                        </Button>
                        {!category.is_archived && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => handleOpenCreateSub(category)}
                            className={cn('text-xs', theme.text)}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Subcategoria
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => handleOpenEdit(category)}
                          title="Editar categoria"
                          aria-label={`Editar ${category.name}`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => handleToggleArchive(category)}
                          disabled={archiveMutation.isPending}
                          title={category.is_archived ? 'Restaurar categoria' : 'Arquivar categoria'}
                          aria-label={
                            category.is_archived
                              ? `Restaurar ${category.name}`
                              : `Arquivar ${category.name}`
                          }
                        >
                          {category.is_archived ? (
                            <ArchiveRestore className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Archive className="h-3.5 w-3.5" />
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => setDeleteTarget(category)}
                          title="Excluir categoria"
                          aria-label={`Excluir ${category.name}`}
                          className="text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>

                  {/* Subcategorias */}
                  {hasSubs && expanded && (
                    <div className="border-t border-slate-100/80 bg-slate-50/40 dark:border-slate-800/60 dark:bg-slate-950/30">
                      {category.subcategories.map((sub) => (
                        <div
                          key={sub.id}
                          className={cn(
                            'flex items-center justify-between gap-3 border-b border-slate-100/70 py-2.5 pr-4 pl-14 last:border-b-0 transition-colors hover:bg-slate-100/60 dark:border-slate-800/50 dark:hover:bg-slate-800/40',
                            sub.is_archived && 'opacity-60',
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="h-px w-3 bg-slate-300 dark:bg-slate-700" />
                            <div
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full leading-none text-white shadow-xs ring-1 ring-black/5 dark:ring-white/10"
                              style={{ backgroundColor: sub.color || category.color || '#64748B' }}
                            >
                              <CategoryIcon name={sub.icon} className="h-3.5 w-3.5" />
                            </div>
                            <span className="truncate text-sm text-slate-700 dark:text-slate-200">
                              {sub.name}
                            </span>
                            {sub.is_archived && (
                              <Badge variant="outline" className="text-[10px]">
                                Arquivada
                              </Badge>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            {sub.monthly_total_cents !== null &&
                              sub.monthly_total_cents !== undefined && (
                                <div
                                  className="mr-1 text-right"
                                  title={`Total movimentado em ${monthLabel}`}
                                >
                                  <MoneyValue
                                    cents={sub.monthly_total_cents}
                                    size="xs"
                                    tone={
                                      sub.monthly_total_cents === 0
                                        ? 'muted'
                                        : activeTab === 'income'
                                          ? 'income'
                                          : 'expense'
                                    }
                                  />
                                </div>
                              )}
                            <div className="flex shrink-0 items-center gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => handleOpenEdit(sub)}
                                title="Editar subcategoria"
                                aria-label={`Editar ${sub.name}`}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => handleToggleArchive(sub)}
                                disabled={archiveMutation.isPending}
                                title={sub.is_archived ? 'Restaurar subcategoria' : 'Arquivar subcategoria'}
                                aria-label={
                                  sub.is_archived ? `Restaurar ${sub.name}` : `Arquivar ${sub.name}`
                                }
                              >
                                {sub.is_archived ? (
                                  <ArchiveRestore className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                  <Archive className="h-3.5 w-3.5" />
                                )}
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => setDeleteTarget(sub)}
                                title="Excluir subcategoria"
                                aria-label={`Excluir ${sub.name}`}
                                className="text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Modal de criação / edição */}
      <CategoryFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        category={editingCategory}
        defaultType={activeTab}
        defaultParentId={defaultParentId}
        rootCategories={allRootCategories}
      />

      {/* Modal de confirmação de exclusão */}
      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Excluir categoria"
        description="Esta ação é permanente caso não existam lançamentos vinculados."
        className="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Deseja realmente excluir{' '}
            <strong className="font-semibold text-slate-900 dark:text-slate-100">
              {deleteTarget?.name}
            </strong>
            ? Caso ela já possua lançamentos ou subcategorias, prefira usar{' '}
            <strong>Arquivar</strong>.
          </p>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={deleteMutation.isPending}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmDelete}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? 'Excluindo...' : 'Excluir'}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
