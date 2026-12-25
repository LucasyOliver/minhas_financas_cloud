import * as React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  Pencil,
  Plus,
  Tag,
  Trash2,
  X,
} from 'lucide-react';

import { EmptyState } from '@/components/shared/EmptyState';
import { PageHeaderAccent } from '@/components/shared/PageHeaderAccent';
import { useToast } from '@/components/shared/ToastProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Label, Switch } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import {
  useArchiveTag,
  useCreateTag,
  useDeleteTag,
  useTags,
  useUpdateTag,
} from '@/hooks/useCategories';
import { getDomainTheme } from '@/lib/domainTheme';
import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';
import type { TagOut } from '@/types/categories';
import { ApiError } from '@/types/common';

const TAG_COLORS = [
  '#2563EB',
  '#7C3AED',
  '#DB2777',
  '#DC2626',
  '#EA580C',
  '#D97706',
  '#16A34A',
  '#059669',
  '#0891B2',
  '#475569',
];

export function TagsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { searchQuery, setSearchQuery } = useAppState();
  const [showArchived, setShowArchived] = React.useState(false);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editingTag, setEditingTag] = React.useState<TagOut | null>(null);
  const [name, setName] = React.useState('');
  const [color, setColor] = React.useState('#2563EB');
  const [formError, setFormError] = React.useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = React.useState<TagOut | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const params = new URLSearchParams(location.search);
    const state = location.state as { openCreate?: boolean } | null;
    if (params.get('new') === '1' || state?.openCreate) {
      setFormError(null);
      setEditingTag(null);
      setName('');
      setColor('#2563EB');
      setFormOpen(true);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.pathname, location.search, location.state, navigate]);

  const { data: tags = [], isLoading, isError, error, refetch } = useTags(showArchived);
  const createMutation = useCreateTag();
  const updateMutation = useUpdateTag();
  const archiveMutation = useArchiveTag();
  const deleteMutation = useDeleteTag();

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const filteredTags = React.useMemo(() => {
    if (!normalizedSearch) return tags;
    return tags.filter((tag) => tag.name.toLowerCase().includes(normalizedSearch));
  }, [tags, normalizedSearch]);

  const handleOpenCreate = () => {
    setActionError(null);
    setFormError(null);
    setEditingTag(null);
    setName('');
    setColor('#2563EB');
    setFormOpen(true);
  };

  const handleOpenEdit = (tag: TagOut) => {
    setActionError(null);
    setFormError(null);
    setEditingTag(tag);
    setName(tag.name);
    setColor(tag.color || '#64748B');
    setFormOpen(true);
  };

  const isSaving = createMutation.isPending || updateMutation.isPending;

  const handleSubmit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setFormError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('Informe um nome para a tag.');
      return;
    }

    try {
      if (editingTag) {
        await updateMutation.mutateAsync({
          id: editingTag.id,
          payload: { name: trimmedName, color },
        });
      } else {
        await createMutation.mutateAsync({ name: trimmedName, color });
      }
      setFormOpen(false);
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
      } else {
        setFormError('Não foi possível salvar a tag. Tente novamente.');
      }
    }
  };

  const handleToggleArchive = async (tag: TagOut) => {
    setActionError(null);
    const nextArchived = !tag.is_archived;
    try {
      await archiveMutation.mutateAsync({
        id: tag.id,
        isArchived: nextArchived,
      });
      toast.success(
        nextArchived
          ? `Tag "${tag.name}" arquivada.`
          : `Tag "${tag.name}" restaurada.`,
      );
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Não foi possível alterar o status da tag.';
      setActionError(msg);
      toast.error('Erro ao atualizar tag', msg);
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
              `A tag "${deleteTarget.name}" está vinculada a lançamentos ou orçamentos e não pode ser excluída.`,
          );
        } else {
          setActionError(err.message);
        }
      } else {
        setActionError('Não foi possível excluir a tag.');
      }
    }
  };

  const theme = getDomainTheme('tags');

  return (
    <div className="flex flex-col gap-4 pb-8">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-stretch gap-3">
          <PageHeaderAccent domain="tags" />
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Tags
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Etiquetas transversais para agrupar lançamentos, viagens, projetos e reembolsos ·{' '}
              {filteredTags.length} {filteredTags.length === 1 ? 'tag' : 'tags'}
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
              id="toggle-archived-tags"
              checked={showArchived}
              onCheckedChange={setShowArchived}
            />
            <Label
              htmlFor="toggle-archived-tags"
              className="cursor-pointer select-none text-xs text-slate-600 dark:text-slate-300"
            >
              Mostrar arquivadas
            </Label>
          </div>

          <Button onClick={handleOpenCreate} className={theme.cta}>
            <Plus className="h-4 w-4" />
            Nova tag
          </Button>
        </div>
      </div>

      {/* Erro de exclusão / ação */}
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

      {/* Conteúdo */}
      {isError ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center dark:border-slate-800 dark:bg-slate-900">
          <AlertCircle className="h-8 w-8 text-red-500" />
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Erro ao carregar tags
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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="flex animate-pulse items-center justify-between rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center gap-3">
                <div className="h-3.5 w-3.5 rounded-full bg-slate-200 dark:bg-slate-800" />
                <div className="h-4 w-28 rounded bg-slate-200 dark:bg-slate-800" />
              </div>
              <div className="h-5 w-16 rounded-full bg-slate-100 dark:bg-slate-800" />
            </div>
          ))}
        </div>
      ) : filteredTags.length === 0 ? (
        <Card>
          <EmptyState
            domain="tags"
            icon={<Tag className="h-5 w-5" />}
            title={
              normalizedSearch
                ? 'Nenhuma tag encontrada para a busca'
                : 'Nenhuma tag cadastrada ainda'
            }
            description={
              normalizedSearch
                ? 'Tente outro termo ou limpe a busca na barra superior.'
                : 'Crie tags como "Reembolso", "Viagem" ou "Trabalho" para cruzar dados entre categorias.'
            }
            actionLabel={normalizedSearch ? 'Limpar busca' : '+ Nova tag'}
            onAction={
              normalizedSearch ? () => setSearchQuery('') : handleOpenCreate
            }
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filteredTags.map((tag) => (
            <div
              key={tag.id}
              className={cn(
                'flex items-center justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-card)] px-4 py-3.5 shadow-none transition-colors hover:border-slate-300 dark:hover:border-slate-700',
                tag.is_archived && 'opacity-60',
              )}
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className="h-3.5 w-3.5 shrink-0 rounded-full ring-2 ring-slate-200/70 dark:ring-slate-700/70"
                  style={{ backgroundColor: tag.color || '#64748B' }}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {tag.name}
                    </span>
                    {tag.is_archived && (
                      <Badge variant="outline" className="text-[10px]">
                        Arquivada
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {tag.usage_count}{' '}
                    {tag.usage_count === 1 ? 'lançamento vinculado' : 'lançamentos vinculados'}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => handleOpenEdit(tag)}
                  title="Editar tag"
                  aria-label={`Editar ${tag.name}`}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => void handleToggleArchive(tag)}
                  disabled={archiveMutation.isPending}
                  title={tag.is_archived ? 'Restaurar tag' : 'Arquivar tag'}
                  aria-label={
                    tag.is_archived
                      ? `Restaurar ${tag.name}`
                      : `Arquivar ${tag.name}`
                  }
                >
                  {tag.is_archived ? (
                    <ArchiveRestore className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Archive className="h-3.5 w-3.5" />
                  )}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setDeleteTarget(tag)}
                  title="Excluir tag"
                  aria-label={`Excluir ${tag.name}`}
                  className="text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal de criar / editar tag */}
      <Dialog
        open={formOpen}
        onOpenChange={setFormOpen}
        title={editingTag ? 'Editar tag' : 'Nova tag'}
        description="Defina um nome e uma cor para identificar facilmente seus lançamentos."
        className="max-w-md"
      >
        <form
          onSubmit={handleSubmit}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              void handleSubmit();
            }
          }}
          className="space-y-4"
        >
          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {formError}
            </div>
          )}

          {/* Preview */}
          <div className="flex items-center justify-center rounded-xl border border-slate-200/80 bg-slate-50/70 py-3 dark:border-slate-800 dark:bg-slate-800/40">
            <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-800 shadow-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: color }}
              />
              {name.trim() || 'Pré-visualização'}
            </span>
          </div>

          <div>
            <Label htmlFor="tag-name" className="mb-1.5">
              Nome da tag *
            </Label>
            <Input
              id="tag-name"
              placeholder="Ex.: Viagem, Reembolso, Trabalho..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
              required
            />
          </div>

          <div>
            <Label className="mb-1.5">Cor</Label>
            <div className="flex flex-wrap items-center gap-2">
              {TAG_COLORS.map((swatch) => (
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

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setFormOpen(false)}
              disabled={isSaving}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={isSaving}>
              {isSaving
                ? 'Salvando...'
                : editingTag
                  ? 'Salvar alterações'
                  : 'Criar tag'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Modal de confirmação de exclusão */}
      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Excluir tag"
        description="A tag só pode ser excluída se não estiver vinculada a lançamentos."
        className="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Deseja excluir a tag{' '}
            <strong className="font-semibold text-slate-900 dark:text-slate-100">
              {deleteTarget?.name}
            </strong>
            ?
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
