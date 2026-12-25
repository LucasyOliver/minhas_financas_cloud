import * as React from 'react';
import { AlertCircle, Check, X } from 'lucide-react';

import { useToast } from '@/components/shared/ToastProvider';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useAccounts } from '@/hooks/useAccounts';
import { useCreateGoal, useUpdateGoal } from '@/hooks/useGoals';
import { centsToInputString, parseBRLToCents } from '@/lib/currency';
import { getDomainTheme } from '@/lib/domainTheme';
import { cn } from '@/lib/utils';
import { CategoryIcon } from '@/pages/Categories/CategoryFormDialog';
import { ApiError } from '@/types/common';
import type { GoalCreateIn, GoalOut, GoalPatchIn } from '@/types/goals';

const GOAL_COLORS = [
  '#DF9A26',
  '#F59E0B',
  '#10B981',
  '#14B8A6',
  '#0EA5E9',
  '#2563EB',
  '#6366F1',
  '#8B5CF6',
  '#EC4899',
  '#EF4444',
  '#F97316',
  '#64748B',
] as const;

const GOAL_EMOJIS = [
  { emoji: '🏠', label: 'Casa / Imóvel' },
  { emoji: '🚗', label: 'Carro / Veículo' },
  { emoji: '✈️', label: 'Viagem' },
  { emoji: '🎓', label: 'Educação' },
  { emoji: '💍', label: 'Casamento' },
  { emoji: '💻', label: 'Tecnologia' },
  { emoji: '🛡️', label: 'Reserva de emergência' },
  { emoji: '🏖️', label: 'Férias / Lazer' },
  { emoji: '💰', label: 'Patrimônio / Dinheiro' },
  { emoji: '🏥', label: 'Saúde' },
  { emoji: '🎯', label: 'Meta / Objetivo' },
  { emoji: '🪴', label: 'Qualidade de vida' },
] as const;

const SELECT_CLASS =
  'flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]';

const OPTION_CLASS =
  'bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100';

const MAX_EMOJI_UTF16_LENGTH = 16;

function extractFirstGrapheme(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter('pt-BR', { granularity: 'grapheme' });
    const first = Array.from(segmenter.segment(trimmed))[0];
    return first?.segment ?? '';
  }
  return Array.from(trimmed)[0] ?? '';
}

export interface GoalFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  goal: GoalOut | null;
  onSaved?: (goal: GoalOut) => void;
}

export function GoalFormDialog({
  open,
  onOpenChange,
  goal,
  onSaved,
}: GoalFormDialogProps) {
  const isEditing = goal !== null;
  const { toast } = useToast();
  const goalsTheme = getDomainTheme('goals');

  const { data: accountsData } = useAccounts({ include_archived: false });
  const accounts = accountsData?.items ?? [];

  const createMutation = useCreateGoal();
  const updateMutation = useUpdateGoal();

  const [name, setName] = React.useState('');
  const [targetStr, setTargetStr] = React.useState('');
  const [initialStr, setInitialStr] = React.useState('0,00');
  const [targetDate, setTargetDate] = React.useState('');
  const [color, setColor] = React.useState<string>('#DF9A26');
  const [icon, setIcon] = React.useState<string>('🎯');
  const [customEmoji, setCustomEmoji] = React.useState('');
  const [linkedAccountId, setLinkedAccountId] = React.useState<string>('');
  const [notes, setNotes] = React.useState('');
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setErrorMessage(null);
    if (goal) {
      setName(goal.name);
      setTargetStr(centsToInputString(goal.target_cents));
      setInitialStr(centsToInputString(goal.initial_cents));
      setTargetDate(goal.target_date ?? '');
      setColor(goal.color || '#DF9A26');
      setIcon(goal.icon || 'target');
      const isPreset = GOAL_EMOJIS.some((item) => item.emoji === goal.icon);
      setCustomEmoji(!isPreset && goal.icon && goal.icon !== 'target' ? goal.icon : '');
      setLinkedAccountId(
        goal.linked_account_id !== null ? String(goal.linked_account_id) : '',
      );
      setNotes(goal.notes ?? '');
    } else {
      setName('');
      setTargetStr('');
      setInitialStr('0,00');
      setTargetDate('');
      setColor('#DF9A26');
      setIcon('🎯');
      setCustomEmoji('');
      setLinkedAccountId('');
      setNotes('');
    }
  }, [open, goal]);

  const isSubmitting = createMutation.isPending || updateMutation.isPending;

  const handleCustomEmojiChange = (rawValue: string) => {
    setCustomEmoji(rawValue);
    const trimmed = rawValue.trim();
    if (!trimmed) return;
    const grapheme = extractFirstGrapheme(trimmed);
    if (grapheme && grapheme.length <= MAX_EMOJI_UTF16_LENGTH) {
      setIcon(grapheme);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMessage('Informe o nome do objetivo.');
      return;
    }

    const targetCents = parseBRLToCents(targetStr);
    if (targetCents <= 0) {
      setErrorMessage('O valor da meta deve ser maior que zero.');
      return;
    }

    const initialCents = parseBRLToCents(initialStr);
    if (initialCents < 0) {
      setErrorMessage('O valor inicial não pode ser negativo.');
      return;
    }

    const resolvedIcon = icon.trim() || '🎯';
    const parsedAccountId = linkedAccountId
      ? Number.parseInt(linkedAccountId, 10)
      : null;

    try {
      if (isEditing && goal) {
        const hadTargetDate = Boolean(goal.target_date);
        const hadLinkedAccount = goal.linked_account_id !== null;

        const payload: GoalPatchIn = {
          name: trimmedName,
          icon: resolvedIcon,
          color,
          target_cents: targetCents,
          initial_cents: initialCents,
          notes: notes.trim(),
          ...(targetDate
            ? { target_date: targetDate, clear_target_date: false }
            : hadTargetDate
              ? { clear_target_date: true }
              : {}),
          ...(parsedAccountId !== null
            ? { linked_account_id: parsedAccountId, clear_linked_account: false }
            : hadLinkedAccount
              ? { clear_linked_account: true }
              : {}),
        };

        const updated = await updateMutation.mutateAsync({
          id: goal.id,
          payload,
        });
        toast.success(
          'Objetivo atualizado',
          `"${updated.name}" foi salvo com sucesso.`,
        );
        onSaved?.(updated);
        onOpenChange(false);
      } else {
        const payload: GoalCreateIn = {
          name: trimmedName,
          target_cents: targetCents,
          initial_cents: initialCents,
          target_date: targetDate || null,
          icon: resolvedIcon,
          color,
          linked_account_id: parsedAccountId,
          notes: notes.trim(),
        };

        const created = await createMutation.mutateAsync(payload);
        if (created.status === 'completed') {
          toast.success(
            '🎉 Objetivo criado e já alcançado!',
            `"${created.name}" iniciou com 100% da meta atingida.`,
          );
        } else {
          toast.success(
            'Objetivo criado',
            `"${created.name}" foi adicionado aos seus objetivos.`,
          );
        }
        onSaved?.(created);
        onOpenChange(false);
      }
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Não foi possível salvar o objetivo. Tente novamente.';
      setErrorMessage(msg);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEditing ? 'Editar objetivo' : 'Novo objetivo'}
      description={
        isEditing
          ? 'Atualize meta, prazo, ícone, conta vinculada ou observações.'
          : 'Defina uma meta financeira para acompanhar seu progresso.'
      }
      className="max-w-xl"
    >
      <form
        onSubmit={handleSubmit}
        className="max-h-[78vh] space-y-4 overflow-y-auto pr-1"
      >
        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Preview + Nome */}
        <div className="flex items-end gap-3">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white shadow-xs ring-2 ring-black/5 dark:ring-white/10"
            style={{ backgroundColor: color }}
            title="Prévia do ícone e cor"
          >
            <CategoryIcon name={icon} className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            <Label htmlFor="goal-name">Nome do objetivo *</Label>
            <Input
              id="goal-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Reserva de emergência, Viagem, Carro novo"
              maxLength={120}
              required
              autoFocus
            />
          </div>
        </div>

        {/* Valor da meta & Valor inicial */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="goal-target">Valor da meta (R$) *</Label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400 dark:text-slate-500">
                R$
              </span>
              <Input
                id="goal-target"
                type="text"
                inputMode="decimal"
                value={targetStr}
                onChange={(e) => setTargetStr(e.target.value)}
                placeholder="10.000,00"
                className="pl-9 tabular-nums"
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="goal-initial">Valor inicial (R$)</Label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400 dark:text-slate-500">
                R$
              </span>
              <Input
                id="goal-initial"
                type="text"
                inputMode="decimal"
                value={initialStr}
                onChange={(e) => setInitialStr(e.target.value)}
                placeholder="0,00"
                className="pl-9 tabular-nums"
              />
            </div>
          </div>
        </div>

        {/* Data alvo & Conta vinculada */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="goal-target-date">Data alvo (opcional)</Label>
              {targetDate && (
                <button
                  type="button"
                  onClick={() => setTargetDate('')}
                  className="inline-flex items-center gap-0.5 text-[11px] font-medium text-slate-500 transition-colors hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                  Limpar data
                </button>
              )}
            </div>
            <Input
              id="goal-target-date"
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="dark:[color-scheme:dark]"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="goal-linked-account">
              Conta vinculada (opcional)
            </Label>
            <select
              id="goal-linked-account"
              value={linkedAccountId}
              onChange={(e) => setLinkedAccountId(e.target.value)}
              className={SELECT_CLASS}
            >
              <option value="" className={OPTION_CLASS}>
                Nenhuma conta vinculada
              </option>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id} className={OPTION_CLASS}>
                  {acc.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Seletor de Cor */}
        <div className="space-y-2">
          <Label>Cor de destaque</Label>
          <div className="flex flex-wrap items-center gap-2">
            {GOAL_COLORS.map((swatch) => {
              const selected = color.toLowerCase() === swatch.toLowerCase();
              return (
                <button
                  key={swatch}
                  type="button"
                  onClick={() => setColor(swatch)}
                  aria-label={`Selecionar cor ${swatch}`}
                  aria-pressed={selected}
                  className={cn(
                    'flex h-7 w-7 items-center justify-center rounded-full transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 cursor-pointer',
                    selected &&
                      'ring-2 ring-slate-900 ring-offset-2 dark:ring-white dark:ring-offset-slate-900',
                  )}
                  style={{ backgroundColor: swatch }}
                >
                  {selected && <Check className="h-3.5 w-3.5 text-white" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Seletor de Emojis + Campo livre */}
        <div className="space-y-2">
          <Label>Ícone / Emoji</Label>
          <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-12">
            {GOAL_EMOJIS.map((item) => {
              const active = icon === item.emoji;
              return (
                <button
                  key={item.emoji}
                  type="button"
                  title={item.label}
                  aria-label={item.label}
                  aria-pressed={active}
                  onClick={() => {
                    setIcon(item.emoji);
                    setCustomEmoji('');
                  }}
                  className={cn(
                    'flex h-9 items-center justify-center rounded-xl border text-lg transition-colors cursor-pointer',
                    active
                      ? 'border-amber-500 bg-amber-500/12 ring-1 ring-amber-500/40 dark:border-amber-400 dark:bg-amber-400/15'
                      : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-800/60 dark:hover:bg-slate-800',
                  )}
                >
                  <span aria-hidden="true">{item.emoji}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <div className="min-w-0 flex-1">
              <Input
                type="text"
                value={customEmoji}
                onChange={(e) => handleCustomEmojiChange(e.target.value)}
                placeholder="Ou digite/cole qualquer emoji (ex.: 🎸, 🐕, 🏍️)"
                aria-label="Emoji personalizado"
                maxLength={MAX_EMOJI_UTF16_LENGTH}
              />
            </div>
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              title="Ícone atual selecionado"
            >
              <CategoryIcon name={icon} className="h-4 w-4" />
            </div>
          </div>
        </div>

        {/* Notas */}
        <div className="space-y-1.5">
          <Label htmlFor="goal-notes">Notas (opcional)</Label>
          <textarea
            id="goal-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Detalhes do plano, estratégia de aportes, observações..."
            className="flex w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs transition-colors placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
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
            className={goalsTheme.cta}
          >
            {isSubmitting
              ? 'Salvando...'
              : isEditing
                ? 'Salvar alterações'
                : 'Criar objetivo'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
