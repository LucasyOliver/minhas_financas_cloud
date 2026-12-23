import { ArrowDownLeft, Check, Clock, PiggyBank } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { Card, CardContent } from '@/components/ui/card';
import { formatCentsToBRL } from '@/lib/currency';
import { cn } from '@/lib/utils';
import type { BalanceTimelineOut, TransfersSummaryOut } from '@/types/reports';

interface BalanceTimelineCardProps {
  timeline: BalanceTimelineOut;
  transfersSummary: TransfersSummaryOut;
}

function getAmountColor(cents: number, isHero = false): string {
  if (cents < 0) {
    return 'text-red-600 dark:text-red-400';
  }
  return isHero
    ? 'text-slate-900 dark:text-white'
    : 'text-slate-800 dark:text-slate-100';
}

export function BalanceTimelineCard({
  timeline,
  transfersSummary,
}: BalanceTimelineCardProps) {
  const navigate = useNavigate();
  const hasSaved = transfersSummary.saved_cents > 0;
  const hasWithdrawal = transfersSummary.withdrawal_cents > 0;

  return (
    <Card className="flex h-full flex-col justify-between">
      <CardContent className="flex flex-1 flex-col justify-between gap-4 p-5">
        <div
          onClick={() => navigate('/accounts')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              navigate('/accounts');
            }
          }}
          role="button"
          tabIndex={0}
          title="Ver detalhamento das contas"
          className="relative flex flex-1 flex-col justify-between gap-5 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-xl cursor-pointer group"
        >
          {/* Linha conectora vertical centralizada atrás dos ícones (coluna w-7 = 28px -> centro 14px) */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-4 bottom-4 left-[13px] w-0.5 bg-slate-200 dark:bg-slate-700/80"
          />

          {/* Nó 1: Saldo Inicial */}
          <div className="relative z-10 flex items-center gap-3.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-white shadow-xs ring-4 ring-white dark:bg-blue-500 dark:ring-slate-900">
                <Check className="h-3 w-3 stroke-[2.75]" />
              </span>
            </div>
            <div className="min-w-0">
              <p
                className={cn(
                  'truncate text-[15px] font-semibold leading-tight tabular-nums',
                  getAmountColor(timeline.opening_cents),
                )}
              >
                {formatCentsToBRL(timeline.opening_cents)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Inicial
              </p>
            </div>
          </div>

          {/* Nó 2: Saldo Atual (Destaque Principal) */}
          <div className="relative z-10 flex items-center gap-3.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-100 ring-4 ring-white transition-transform group-hover:scale-105 dark:bg-blue-950/90 dark:ring-slate-900">
              <span className="h-3.5 w-3.5 rounded-full bg-blue-600 shadow-xs dark:bg-blue-400" />
            </div>
            <div className="min-w-0">
              <p
                className={cn(
                  'truncate text-2xl font-bold tracking-tight leading-tight tabular-nums',
                  getAmountColor(timeline.current_cents, true),
                )}
              >
                {formatCentsToBRL(timeline.current_cents)}
              </p>
              <p className="mt-0.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                Saldo atual
              </p>
            </div>
          </div>

          {/* Nó 3: Saldo Previsto */}
          <div className="relative z-10 flex items-center gap-3.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center">
              <span className="flex h-5 w-5 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-500 ring-4 ring-white dark:border-slate-600 dark:bg-slate-900 dark:text-slate-400 dark:ring-slate-900">
                <Clock className="h-3 w-3" />
              </span>
            </div>
            <div className="min-w-0">
              <p
                className={cn(
                  'truncate text-[15px] font-semibold leading-tight tabular-nums',
                  getAmountColor(timeline.projected_cents),
                )}
              >
                {formatCentsToBRL(timeline.projected_cents)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Previsto
              </p>
            </div>
          </div>
        </div>

        {(hasSaved || hasWithdrawal) && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
            {hasSaved && (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 tabular-nums dark:bg-emerald-950/70 dark:text-emerald-300"
                title="Transferências para contas fora do saldo geral"
              >
                <PiggyBank className="h-3 w-3 shrink-0" />
                Poupado: {formatCentsToBRL(transfersSummary.saved_cents)}
              </span>
            )}
            {hasWithdrawal && (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-700 tabular-nums dark:bg-amber-950/70 dark:text-amber-300"
                title="Resgates vindos de contas fora do saldo geral"
              >
                <ArrowDownLeft className="h-3 w-3 shrink-0" />
                Resgate: {formatCentsToBRL(transfersSummary.withdrawal_cents)}
              </span>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
