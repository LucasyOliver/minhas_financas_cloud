import * as React from 'react';
import { AlertCircle, Check, Pin, X } from 'lucide-react';

import { useToast } from '@/components/shared/ToastProvider';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Label, Switch } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useCreateNote, useUpdateNote } from '@/hooks/useNotes';
import { getDomainTheme } from '@/lib/domainTheme';
import { cn } from '@/lib/utils';
import { ApiError } from '@/types/common';
import type { NoteCreateIn, NoteOut, NotePatchIn } from '@/types/notes';

const NOTE_COLORS = [
  { hex: '#3B82F6', label: 'Azul' },
  { hex: '#10B981', label: 'Esmeralda' },
  { hex: '#F59E0B', label: 'Âmbar' },
  { hex: '#EF4444', label: 'Vermelho' },
  { hex: '#8B5CF6', label: 'Roxo' },
  { hex: '#EC4899', label: 'Rosa' },
  { hex: '#06B6D4', label: 'Ciano' },
  { hex: '#64748B', label: 'Ardósia' },
] as const;

const MAX_TITLE_LENGTH = 140;

export interface NoteFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  note: NoteOut | null;
  onSaved?: (note: NoteOut) => void;
}

export function NoteFormDialog({
  open,
  onOpenChange,
  note,
  onSaved,
}: NoteFormDialogProps) {
  const isEditing = note !== null;
  const { toast } = useToast();
  const notesTheme = getDomainTheme('notes');

  const createMutation = useCreateNote();
  const updateMutation = useUpdateNote();

  const [title, setTitle] = React.useState('');
  const [content, setContent] = React.useState('');
  const [color, setColor] = React.useState<string>('#3B82F6');
  const [isPinned, setIsPinned] = React.useState(false);
  const [reminderDate, setReminderDate] = React.useState('');
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setErrorMessage(null);
    if (note) {
      setTitle(note.title);
      setContent(note.content ?? '');
      setColor(note.color || '#3B82F6');
      setIsPinned(Boolean(note.is_pinned));
      setReminderDate(note.reminder_date ? note.reminder_date.slice(0, 10) : '');
    } else {
      setTitle('');
      setContent('');
      setColor('#3B82F6');
      setIsPinned(false);
      setReminderDate('');
    }
  }, [open, note]);

  const isSubmitting = createMutation.isPending || updateMutation.isPending;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setErrorMessage('Informe o título da nota.');
      return;
    }

    if (trimmedTitle.length > MAX_TITLE_LENGTH) {
      setErrorMessage(
        `O título deve ter no máximo ${MAX_TITLE_LENGTH} caracteres.`,
      );
      return;
    }

    try {
      if (isEditing && note) {
        const hadReminder = Boolean(note.reminder_date);
        const payload: NotePatchIn = {
          title: trimmedTitle,
          content,
          color,
          is_pinned: isPinned,
          ...(reminderDate
            ? { reminder_date: reminderDate, clear_reminder_date: false }
            : hadReminder
              ? { clear_reminder_date: true }
              : {}),
        };

        const updated = await updateMutation.mutateAsync({
          id: note.id,
          payload,
        });
        toast.success('Nota atualizada', `"${updated.title}" foi salva.`);
        onSaved?.(updated);
        onOpenChange(false);
      } else {
        const payload: NoteCreateIn = {
          title: trimmedTitle,
          content,
          color,
          is_pinned: isPinned,
          reminder_date: reminderDate || null,
        };

        const created = await createMutation.mutateAsync(payload);
        toast.success('Nota criada', `"${created.title}" foi adicionada.`);
        onSaved?.(created);
        onOpenChange(false);
      }
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Não foi possível salvar a nota. Tente novamente.';
      setErrorMessage(msg);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEditing ? 'Editar nota' : 'Nova nota'}
      description={
        isEditing
          ? 'Atualize título, anotações, cor, fixação ou data de lembrete.'
          : 'Registre lembretes, ideias financeiras ou anotações importantes.'
      }
      className="max-w-xl"
    >
      <form
        onSubmit={handleSubmit}
        className="max-h-[78vh] space-y-4 overflow-y-auto pr-1"
      >
        {/* Prévia da faixa superior colorida */}
        <div
          className="h-1.5 w-full rounded-full transition-colors"
          style={{ backgroundColor: color }}
          aria-hidden="true"
        />

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Título */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="note-title">Título *</Label>
            <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
              {title.length}/{MAX_TITLE_LENGTH}
            </span>
          </div>
          <Input
            id="note-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ex.: Checklist IRPF, Negociação de tarifas, Metas do trimestre..."
            maxLength={MAX_TITLE_LENGTH}
            required
            autoFocus
          />
        </div>

        {/* Conteúdo */}
        <div className="space-y-1.5">
          <Label htmlFor="note-content">Conteúdo</Label>
          <textarea
            id="note-content"
            rows={6}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Escreva suas anotações, listas ou detalhes financeiros..."
            className="flex min-h-[140px] w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm leading-relaxed text-slate-900 shadow-xs transition-colors placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
        </div>

        {/* Paleta de cores */}
        <div className="space-y-2">
          <Label>Cor de identificação</Label>
          <div className="flex flex-wrap items-center gap-2.5">
            {NOTE_COLORS.map((swatch) => {
              const selected =
                color.toLowerCase() === swatch.hex.toLowerCase();
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  onClick={() => setColor(swatch.hex)}
                  title={swatch.label}
                  aria-label={`Cor ${swatch.label}`}
                  aria-pressed={selected}
                  className={cn(
                    'flex h-7 w-7 items-center justify-center rounded-full transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 cursor-pointer',
                    selected &&
                      'ring-2 ring-slate-900 ring-offset-2 dark:ring-white dark:ring-offset-slate-900',
                  )}
                  style={{ backgroundColor: swatch.hex }}
                >
                  {selected && <Check className="h-3.5 w-3.5 text-white" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Lembrete e Fixar */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="note-reminder-date">
                Data de lembrete (opcional)
              </Label>
              {reminderDate && (
                <button
                  type="button"
                  onClick={() => setReminderDate('')}
                  className="inline-flex items-center gap-0.5 text-[11px] font-medium text-slate-500 transition-colors hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                  Limpar data
                </button>
              )}
            </div>
            <Input
              id="note-reminder-date"
              type="date"
              value={reminderDate}
              onChange={(e) => setReminderDate(e.target.value)}
              className="dark:[color-scheme:dark]"
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)]/55 px-3.5 py-2.5 sm:self-end">
            <div className="flex min-w-0 items-center gap-2">
              <Pin className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <Label
                htmlFor="note-is-pinned"
                className="cursor-pointer text-xs font-medium text-slate-800 dark:text-slate-100"
              >
                Fixar no topo
              </Label>
            </div>
            <Switch
              id="note-is-pinned"
              checked={isPinned}
              onCheckedChange={setIsPinned}
            />
          </div>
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
            className={notesTheme.cta}
          >
            {isSubmitting
              ? 'Salvando...'
              : isEditing
                ? 'Salvar alterações'
                : 'Criar nota'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
