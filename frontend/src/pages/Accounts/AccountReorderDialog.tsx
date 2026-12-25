import * as React from 'react';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';

import { useToast } from '@/components/shared/ToastProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { useReorderAccounts } from '@/hooks/useAccounts';
import { InstitutionBadge } from '@/lib/institutionLogos';
import { cn } from '@/lib/utils';
import { ACCOUNT_TYPE_LABELS } from '@/pages/Accounts/AccountFormDialog';
import type { AccountSummaryOut } from '@/types/accounts';
import { ApiError } from '@/types/common';

interface AccountReorderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: AccountSummaryOut[];
  year?: number;
  month?: number;
  includeArchived?: boolean;
}

export function AccountReorderDialog({
  open,
  onOpenChange,
  accounts,
  year,
  month,
  includeArchived = false,
}: AccountReorderDialogProps) {
  const { toast } = useToast();
  const reorderMutation = useReorderAccounts();

  const [ordered, setOrdered] = React.useState<AccountSummaryOut[]>([]);
  const [draggedId, setDraggedId] = React.useState<number | null>(null);
  const [dragOverId, setDragOverId] = React.useState<number | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setErrorMessage(null);
    setDraggedId(null);
    setDragOverId(null);
    setOrdered(accounts.filter((acc) => !acc.is_archived));
  }, [open, accounts]);

  const moveItem = (fromIndex: number, toIndex: number) => {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= ordered.length ||
      toIndex >= ordered.length
    ) {
      return;
    }
    setOrdered((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  const handleDragStart = (
    event: React.DragEvent<HTMLDivElement>,
    accountId: number,
  ) => {
    setDraggedId(accountId);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(accountId));
  };

  const handleDragOver = (
    event: React.DragEvent<HTMLDivElement>,
    targetId: number,
  ) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (dragOverId !== targetId) {
      setDragOverId(targetId);
    }
  };

  const handleDrop = (
    event: React.DragEvent<HTMLDivElement>,
    targetId: number,
  ) => {
    event.preventDefault();
    const sourceId =
      draggedId ?? Number.parseInt(event.dataTransfer.getData('text/plain'), 10);
    setDraggedId(null);
    setDragOverId(null);

    if (!Number.isFinite(sourceId) || sourceId === targetId) return;

    const fromIndex = ordered.findIndex((item) => item.id === sourceId);
    const toIndex = ordered.findIndex((item) => item.id === targetId);
    moveItem(fromIndex, toIndex);
  };

  const handleDragEnd = () => {
    setDraggedId(null);
    setDragOverId(null);
  };

  const handleSave = async () => {
    if (ordered.length === 0) return;
    setErrorMessage(null);
    try {
      await reorderMutation.mutateAsync({
        accountIds: ordered.map((acc) => acc.id),
        params: {
          year,
          month,
          include_archived: includeArchived,
        },
      });
      toast.success('Ordem das contas atualizada com sucesso.');
      onOpenChange(false);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Não foi possível salvar a nova ordem das contas.';
      setErrorMessage(msg);
      toast.error('Erro ao reordenar contas', msg);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Configurar ordem das contas"
      description="Arraste os itens ou use os botões ↑ / ↓ para definir a ordem de exibição em Contas e no Dashboard."
      className="max-w-lg"
    >
      <div className="space-y-4">
        {errorMessage && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            {errorMessage}
          </div>
        )}

        <div className="max-h-[55vh] space-y-2 overflow-y-auto pr-1">
          {ordered.map((account, index) => {
            const isDragged = draggedId === account.id;
            const isDragOver =
              dragOverId === account.id && draggedId !== account.id;

            return (
              <div
                key={account.id}
                draggable
                onDragStart={(e) => handleDragStart(e, account.id)}
                onDragOver={(e) => handleDragOver(e, account.id)}
                onDrop={(e) => handleDrop(e, account.id)}
                onDragEnd={handleDragEnd}
                className={cn(
                  'flex items-center justify-between gap-3 rounded-xl border bg-[var(--surface-card)] px-3 py-2.5 transition-all select-none cursor-grab active:cursor-grabbing',
                  isDragged
                    ? 'border-blue-400 opacity-50 shadow-none dark:border-blue-500'
                    : isDragOver
                      ? 'border-blue-500 bg-blue-50/70 ring-1 ring-blue-500/30 dark:border-blue-400 dark:bg-blue-950/30'
                      : 'border-[var(--border-hairline)] hover:border-slate-300 dark:hover:border-slate-700',
                )}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <GripVertical className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
                  <span className="w-5 shrink-0 text-center text-xs font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                    {index + 1}
                  </span>
                  <InstitutionBadge
                    institution={account.institution}
                    name={account.name}
                    icon={account.icon}
                    color={account.color}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                        {account.name}
                      </span>
                      {account.is_default && (
                        <Badge variant="success" className="text-[10px]">
                          Padrão
                        </Badge>
                      )}
                    </div>
                    <p className="truncate text-[11px] text-[var(--text-secondary)]">
                      {account.institution
                        ? `${account.institution} · ${ACCOUNT_TYPE_LABELS[account.account_type]}`
                        : ACCOUNT_TYPE_LABELS[account.account_type]}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    disabled={index === 0 || reorderMutation.isPending}
                    onClick={() => moveItem(index, index - 1)}
                    title={`Mover ${account.name} para cima`}
                    aria-label={`Mover ${account.name} para cima`}
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    disabled={
                      index === ordered.length - 1 || reorderMutation.isPending
                    }
                    onClick={() => moveItem(index, index + 1)}
                    title={`Mover ${account.name} para baixo`}
                    aria-label={`Mover ${account.name} para baixo`}
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--border-hairline)] pt-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={reorderMutation.isPending}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={() => void handleSave()}
            disabled={reorderMutation.isPending || ordered.length === 0}
          >
            {reorderMutation.isPending ? 'Salvando...' : 'Salvar ordem'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
