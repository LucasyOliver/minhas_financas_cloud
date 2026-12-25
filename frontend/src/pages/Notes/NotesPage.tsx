import * as React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  Bell,
  ChevronDown,
  ChevronUp,
  Clock,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  StickyNote,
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
import { Input } from '@/components/ui/input';
import {
  useArchiveNote,
  useDeleteNote,
  useNotes,
  usePinNote,
} from '@/hooks/useNotes';
import { getDomainTheme } from '@/lib/domainTheme';
import { formatGoalDateBR, getTodayISO } from '@/lib/goalUtils';
import { cn } from '@/lib/utils';
import { NoteFormDialog } from '@/pages/Notes/NoteFormDialog';
import { ApiError } from '@/types/common';
import type { NoteOut } from '@/types/notes';

function formatUpdatedAtBR(isoDateTime: string): string {
  const parsed = new Date(isoDateTime);
  if (Number.isNaN(parsed.getTime())) {
    return formatGoalDateBR(isoDateTime);
  }
  return parsed.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

type ReminderTone = 'overdue' | 'today' | 'upcoming';

function getReminderStatus(
  reminderDate: string | null,
  todayISO: string,
): { label: string; tone: ReminderTone } | null {
  if (!reminderDate) return null;
  const datePart = reminderDate.slice(0, 10);
  const formatted = formatGoalDateBR(datePart);
  if (datePart < todayISO) {
    return { label: `Vencido · ${formatted}`, tone: 'overdue' };
  }
  if (datePart === todayISO) {
    return { label: `Hoje · ${formatted}`, tone: 'today' };
  }
  return { label: `Lembrete · ${formatted}`, tone: 'upcoming' };
}

function isLongNoteContent(content: string): boolean {
  if (!content) return false;
  if (content.length > 260) return true;
  return content.split('\n').length > 6;
}

function NotesSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
      {[0, 1, 2, 3, 4, 5].map((idx) => (
        <Card key={idx} className="overflow-hidden">
          <div className="h-1 w-full bg-slate-200 dark:bg-slate-800" />
          <div className="space-y-3 p-4">
            <div className="h-4 w-44 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
            <div className="space-y-2">
              <div className="h-3 w-full animate-pulse rounded bg-slate-200/80 dark:bg-slate-800/80" />
              <div className="h-3 w-5/6 animate-pulse rounded bg-slate-200/80 dark:bg-slate-800/80" />
              <div className="h-3 w-2/3 animate-pulse rounded bg-slate-200/80 dark:bg-slate-800/80" />
            </div>
            <div className="flex justify-between pt-2">
              <div className="h-3 w-24 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-6 w-20 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}

export function NotesPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { toast } = useToast();
  const notesTheme = getDomainTheme('notes');

  const [search, setSearch] = React.useState('');
  const [onlyPinned, setOnlyPinned] = React.useState(false);
  const [includeArchived, setIncludeArchived] = React.useState(false);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editingNote, setEditingNote] = React.useState<NoteOut | null>(null);
  const [deletingNote, setDeletingNote] = React.useState<NoteOut | null>(null);
  const [busyNoteId, setBusyNoteId] = React.useState<number | null>(null);
  const [expandedNoteIds, setExpandedNoteIds] = React.useState<
    Record<number, boolean>
  >({});

  // Suporte a ?new=1 (Command Palette)
  React.useEffect(() => {
    const params = new URLSearchParams(location.search);
    const state = location.state as { openCreate?: boolean } | null;
    if (params.get('new') === '1' || state?.openCreate) {
      setEditingNote(null);
      setFormOpen(true);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.pathname, location.search, location.state, navigate]);

  const trimmedSearch = search.trim();
  const { data, isLoading, isFetching, isError, error, refetch } = useNotes({
    include_archived: includeArchived,
    only_pinned: onlyPinned,
    search: trimmedSearch || undefined,
  });

  const pinNoteMutation = usePinNote();
  const archiveNoteMutation = useArchiveNote();
  const deleteNoteMutation = useDeleteNote();

  const items = data?.items ?? [];
  const summary = data?.summary ?? {
    active_count: 0,
    pinned_count: 0,
    archived_count: 0,
  };

  const todayISO = getTodayISO();

  const handleOpenCreate = () => {
    setEditingNote(null);
    setFormOpen(true);
  };

  const handleOpenEdit = (note: NoteOut) => {
    setEditingNote(note);
    setFormOpen(true);
  };

  const handleToggleExpand = (
    event: React.MouseEvent,
    noteId: number,
  ) => {
    event.stopPropagation();
    setExpandedNoteIds((prev) => ({
      ...prev,
      [noteId]: !prev[noteId],
    }));
  };

  const handleTogglePin = async (note: NoteOut) => {
    setBusyNoteId(note.id);
    try {
      const updated = await pinNoteMutation.mutateAsync({
        id: note.id,
        payload: { is_pinned: !note.is_pinned },
      });
      toast.success(
        updated.is_pinned ? 'Nota fixada' : 'Nota desafixada',
        `"${updated.title}" ${updated.is_pinned ? 'foi fixada no topo' : 'voltou para a ordem padrão'}.`,
      );
    } catch (err) {
      toast.error(
        'Erro ao atualizar fixação',
        err instanceof ApiError
          ? err.message
          : 'Não foi possível fixar/desafixar esta nota.',
      );
    } finally {
      setBusyNoteId(null);
    }
  };

  const handleToggleArchive = async (note: NoteOut) => {
    setBusyNoteId(note.id);
    try {
      const updated = await archiveNoteMutation.mutateAsync({
        id: note.id,
        payload: { is_archived: !note.is_archived },
      });
      toast.success(
        updated.is_archived ? 'Nota arquivada' : 'Nota restaurada',
        `"${updated.title}" foi ${updated.is_archived ? 'movida para arquivadas' : 'restaurada às notas ativas'}.`,
      );
    } catch (err) {
      toast.error(
        'Erro ao atualizar arquivo',
        err instanceof ApiError
          ? err.message
          : 'Não foi possível arquivar/restaurar esta nota.',
      );
    } finally {
      setBusyNoteId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingNote) return;
    try {
      const targetTitle = deletingNote.title;
      await deleteNoteMutation.mutateAsync(deletingNote.id);
      setDeletingNote(null);
      toast.success('Nota excluída', `"${targetTitle}" foi removida.`);
    } catch (err) {
      toast.error(
        'Erro ao excluir nota',
        err instanceof ApiError
          ? err.message
          : 'Não foi possível excluir esta nota.',
      );
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-5">
      {/* Header da página */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <PageHeaderAccent domain="notes" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                Notas
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <span className="tabular-nums">
                  {summary.active_count}{' '}
                  {summary.active_count === 1 ? 'ativa' : 'ativas'}
                </span>
                <span aria-hidden="true" className="opacity-50">
                  ·
                </span>
                <span className="tabular-nums">
                  {summary.pinned_count}{' '}
                  {summary.pinned_count === 1 ? 'fixada' : 'fixadas'}
                </span>
              </span>
              {isFetching && !isLoading && (
                <RefreshCw
                  className="h-3.5 w-3.5 animate-spin text-slate-400 dark:text-slate-500"
                  aria-label="Atualizando notas"
                />
              )}
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Anotações financeiras rápidas, checklists e lembretes com datas.
            </p>
          </div>
        </div>

        <Button
          type="button"
          onClick={handleOpenCreate}
          className={notesTheme.cta}
        >
          <Plus className="h-4 w-4" />
          Nova nota
        </Button>
      </div>

      {/* Barra de busca instantânea + filtros */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:max-w-sm sm:flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <Input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar notas por título ou conteúdo..."
            aria-label="Buscar notas"
            className="h-9 pl-8 pr-8 text-xs"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Limpar busca"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={onlyPinned}
            onClick={() => setOnlyPinned((prev) => !prev)}
            className={cn(
              'inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors cursor-pointer',
              onlyPinned
                ? notesTheme.pillActive
                : 'border-[var(--border-hairline)] bg-[var(--surface-card)] text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100',
            )}
          >
            <Pin className="h-3.5 w-3.5" />
            <span>Apenas fixadas</span>
            {summary.pinned_count > 0 && (
              <span className="rounded-full bg-black/8 px-1.5 py-0.2 text-[10px] font-semibold tabular-nums dark:bg-white/10">
                {summary.pinned_count}
              </span>
            )}
          </button>

          <button
            type="button"
            aria-pressed={includeArchived}
            onClick={() => setIncludeArchived((prev) => !prev)}
            className={cn(
              'inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors cursor-pointer',
              includeArchived
                ? notesTheme.pillActive
                : 'border-[var(--border-hairline)] bg-[var(--surface-card)] text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100',
            )}
          >
            <Archive className="h-3.5 w-3.5" />
            <span>Mostrar arquivadas</span>
            {summary.archived_count > 0 && (
              <span className="rounded-full bg-black/8 px-1.5 py-0.2 text-[10px] font-semibold tabular-nums dark:bg-white/10">
                {summary.archived_count}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Conteúdo principal */}
      {isLoading ? (
        <NotesSkeleton />
      ) : isError ? (
        <Card className="p-8">
          <div className="flex flex-col items-center justify-center gap-3 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400">
              <AlertCircle className="h-5 w-5" />
            </span>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Não foi possível carregar as notas
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                {error instanceof ApiError
                  ? error.message
                  : 'Verifique a conexão e tente novamente.'}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => refetch()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Tentar novamente
            </Button>
          </div>
        </Card>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            domain="notes"
            icon={<StickyNote className="h-5 w-5" />}
            title={
              trimmedSearch
                ? 'Nenhuma nota encontrada'
                : onlyPinned
                  ? 'Nenhuma nota fixada'
                  : 'Nenhuma nota criada ainda'
            }
            description={
              trimmedSearch
                ? `Não encontramos notas correspondentes a "${trimmedSearch}".`
                : onlyPinned
                  ? 'Fixe suas anotações mais importantes para mantê-las sempre no topo.'
                  : 'Crie notas avulsas para registrar planos, lembretes, acordos e ideias financeiras.'
            }
            actionLabel={
              trimmedSearch
                ? 'Limpar busca'
                : onlyPinned
                  ? 'Mostrar todas as notas'
                  : '+ Nova nota'
            }
            onAction={
              trimmedSearch
                ? () => setSearch('')
                : onlyPinned
                  ? () => setOnlyPinned(false)
                  : handleOpenCreate
            }
          />
        </Card>
      ) : (
        <div
          className={cn(
            'grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 transition-opacity',
            isFetching && 'opacity-85',
          )}
        >
          {items.map((note) => {
            const reminder = getReminderStatus(note.reminder_date, todayISO);
            const isBusy = busyNoteId === note.id;
            const isExpanded = Boolean(expandedNoteIds[note.id]);
            const canExpand = isLongNoteContent(note.content);

            return (
              <Card
                key={note.id}
                className={cn(
                  'flex flex-col justify-between overflow-hidden transition-colors hover:border-slate-300 dark:hover:border-slate-700',
                  note.is_archived && 'opacity-80',
                )}
              >
                {/* Faixa superior colorida discreta (4px) */}
                <div
                  style={{
                    height: '4px',
                    backgroundColor: note.color || '#3B82F6',
                  }}
                  aria-hidden="true"
                />

                {/* Corpo clicável para edição rápida */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => handleOpenEdit(note)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      handleOpenEdit(note);
                    }
                  }}
                  title="Clique para editar esta nota"
                  className="flex flex-1 flex-col gap-3 p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500 cursor-pointer"
                >
                  {/* Cabeçalho: título + badges */}
                  <div className="flex items-start justify-between gap-2">
                    <h2
                      className="line-clamp-2 text-[15px] font-semibold leading-snug text-slate-900 dark:text-slate-100"
                      title={note.title}
                    >
                      {note.title}
                    </h2>

                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                      {note.is_pinned && (
                        <Badge
                          variant="success"
                          className="gap-1 px-2 py-0.5 text-[10px]"
                        >
                          <Pin className="h-2.5 w-2.5" />
                          Fixada
                        </Badge>
                      )}
                      {note.is_archived && (
                        <Badge
                          variant="secondary"
                          className="px-2 py-0.5 text-[10px]"
                        >
                          Arquivada
                        </Badge>
                      )}
                    </div>
                  </div>

                  {/* Conteúdo formatado */}
                  {note.content ? (
                    <div className="space-y-1.5">
                      <p
                        className={cn(
                          'break-words whitespace-pre-wrap text-xs leading-relaxed text-slate-600 dark:text-slate-300',
                          !isExpanded && 'line-clamp-6',
                        )}
                      >
                        {note.content}
                      </p>
                      {canExpand && (
                        <button
                          type="button"
                          onClick={(event) =>
                            handleToggleExpand(event, note.id)
                          }
                          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-emerald-700 hover:underline dark:text-emerald-400 cursor-pointer"
                        >
                          {isExpanded ? (
                            <>
                              <ChevronUp className="h-3 w-3" />
                              Recolher
                            </>
                          ) : (
                            <>
                              <ChevronDown className="h-3 w-3" />
                              Ver mais
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs italic text-slate-400 dark:text-slate-500">
                      Sem conteúdo adicional. Clique para escrever...
                    </p>
                  )}

                  {/* Badge de lembrete */}
                  {reminder && (
                    <div className="mt-auto pt-1">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
                          reminder.tone === 'overdue'
                            ? 'border-red-500/25 bg-red-500/12 text-red-700 dark:border-red-400/25 dark:bg-red-400/15 dark:text-red-300'
                            : reminder.tone === 'today'
                              ? 'border-amber-500/30 bg-amber-500/12 text-amber-800 dark:border-amber-400/30 dark:bg-amber-400/15 dark:text-amber-300'
                              : 'border-slate-200 bg-slate-100/80 text-slate-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300',
                        )}
                      >
                        <Bell className="h-3 w-3 shrink-0" />
                        <span>{reminder.label}</span>
                      </span>
                    </div>
                  )}
                </div>

                {/* Rodapé: data de atualização + ações rápidas inline */}
                <div className="flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--surface-subcard)]/35 px-3.5 py-2.5">
                  <span
                    className="inline-flex min-w-0 items-center gap-1 truncate text-[11px] tabular-nums text-[var(--text-secondary)]"
                    title={`Última atualização: ${formatUpdatedAtBR(note.updated_at)}`}
                  >
                    <Clock className="h-3 w-3 shrink-0" />
                    <span className="truncate">
                      {formatUpdatedAtBR(note.updated_at)}
                    </span>
                  </span>

                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleTogglePin(note)}
                      title={note.is_pinned ? 'Desafixar nota' : 'Fixar nota'}
                      aria-label={
                        note.is_pinned
                          ? `Desafixar nota ${note.title}`
                          : `Fixar nota ${note.title}`
                      }
                      className={cn(
                        'inline-flex h-7 w-7 items-center justify-center rounded-lg transition-colors disabled:opacity-50 cursor-pointer',
                        note.is_pinned
                          ? 'text-emerald-600 hover:bg-emerald-500/12 dark:text-emerald-400'
                          : 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white',
                      )}
                    >
                      {note.is_pinned ? (
                        <PinOff className="h-3.5 w-3.5" />
                      ) : (
                        <Pin className="h-3.5 w-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenEdit(note)}
                      title="Editar nota"
                      aria-label={`Editar nota ${note.title}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleArchive(note)}
                      title={
                        note.is_archived ? 'Restaurar nota' : 'Arquivar nota'
                      }
                      aria-label={
                        note.is_archived
                          ? `Restaurar nota ${note.title}`
                          : `Arquivar nota ${note.title}`
                      }
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                    >
                      {note.is_archived ? (
                        <ArchiveRestore className="h-3.5 w-3.5" />
                      ) : (
                        <Archive className="h-3.5 w-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeletingNote(note)}
                      title="Excluir nota"
                      aria-label={`Excluir nota ${note.title}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Modal Criar / Editar Nota */}
      <NoteFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        note={editingNote}
      />

      {/* Confirmação de Exclusão */}
      <Dialog
        open={deletingNote !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setDeletingNote(null);
        }}
        title="Excluir nota"
        description="Esta ação remove permanentemente esta nota avulsa."
        className="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            Tem certeza que deseja excluir a nota{' '}
            <strong className="font-semibold text-slate-900 dark:text-slate-100">
              {deletingNote?.title}
            </strong>
            ?
          </p>
          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeletingNote(null)}
              disabled={deleteNoteMutation.isPending}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleConfirmDelete()}
              disabled={deleteNoteMutation.isPending}
            >
              {deleteNoteMutation.isPending ? 'Excluindo...' : 'Excluir nota'}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
