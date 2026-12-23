import * as React from 'react';
import { AlertTriangle, CalendarRange, Layers, Repeat } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import type { RecurrenceScope, RecurrenceType } from '@/types/transactions';

interface RecurrenceScopeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: 'edit' | 'delete';
  recurrenceType: RecurrenceType;
  transactionDescription?: string;
  isPending?: boolean;
  onConfirm: (scope: RecurrenceScope) => void;
}

interface ScopeOption {
  value: RecurrenceScope;
  label: string;
  editDescription: string;
  deleteDescription: string;
  Icon: React.ComponentType<{ className?: string }>;
}

const SCOPE_OPTIONS: ScopeOption[] = [
  {
    value: 'only_this',
    label: 'Somente este lançamento',
    editDescription:
      'Altera apenas esta ocorrência, preservando o histórico anterior e os próximos lançamentos.',
    deleteDescription:
      'Remove apenas esta ocorrência, mantendo as demais da série intactas.',
    Icon: Repeat,
  },
  {
    value: 'this_and_future',
    label: 'Este e os próximos',
    editDescription:
      'Aplica as alterações a partir desta ocorrência em diante, preservando o histórico passado.',
    deleteDescription:
      'Exclui esta ocorrência e todas as futuras da série, preservando lançamentos anteriores.',
    Icon: CalendarRange,
  },
  {
    value: 'all',
    label: 'Todos da série',
    editDescription:
      'Aplica as alterações em todas as ocorrências vinculadas a esta série recorrente.',
    deleteDescription:
      'Remove permanentemente todas as ocorrências vinculadas a esta série.',
    Icon: Layers,
  },
];

export function RecurrenceScopeDialog({
  open,
  onOpenChange,
  mode,
  recurrenceType,
  transactionDescription,
  isPending = false,
  onConfirm,
}: RecurrenceScopeDialogProps) {
  const [selectedScope, setSelectedScope] = React.useState<RecurrenceScope>('only_this');

  React.useEffect(() => {
    if (open) {
      setSelectedScope('only_this');
    }
  }, [open]);

  const seriesKindLabel =
    recurrenceType === 'installment' ? 'parcelado' : 'fixo recorrente';

  const title =
    mode === 'delete'
      ? `Excluir lançamento ${seriesKindLabel}`
      : `Editar lançamento ${seriesKindLabel}`;

  const description = transactionDescription
    ? `Escolha como aplicar esta ação em "${transactionDescription}".`
    : 'Escolha quais ocorrências desta série devem ser afetadas.';

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    onConfirm(selectedScope);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      className="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2" role="radiogroup" aria-label="Escopo da recorrência">
          {SCOPE_OPTIONS.map((option) => {
            const checked = selectedScope === option.value;
            const Icon = option.Icon;
            return (
              <label
                key={option.value}
                className={cn(
                  'flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors',
                  checked
                    ? mode === 'delete'
                      ? 'border-red-500 bg-red-50/70 dark:border-red-500 dark:bg-red-950/30'
                      : 'border-blue-500 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/30'
                    : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/60',
                )}
              >
                <input
                  type="radio"
                  name="recurrence-scope"
                  value={option.value}
                  checked={checked}
                  onChange={() => setSelectedScope(option.value)}
                  className="mt-1 h-4 w-4 accent-blue-600 cursor-pointer"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <Icon
                      className={cn(
                        'h-3.5 w-3.5 shrink-0',
                        checked
                          ? mode === 'delete'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-blue-600 dark:text-blue-400'
                          : 'text-slate-400',
                      )}
                    />
                    <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {option.label}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {mode === 'delete'
                      ? option.deleteDescription
                      : option.editDescription}
                  </p>
                </div>
              </label>
            );
          })}
        </div>

        {selectedScope === 'all' && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              Esta ação afetará toda a série, podendo modificar ou remover ocorrências
              anteriores já efetivadas.
            </span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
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
            variant={mode === 'delete' ? 'destructive' : 'default'}
            disabled={isPending}
          >
            {isPending
              ? mode === 'delete'
                ? 'Excluindo...'
                : 'Salvando...'
              : mode === 'delete'
                ? 'Confirmar exclusão'
                : 'Aplicar alterações'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
