import { ArrowDownLeft, Check, Clock, PiggyBank } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { MoneyValue } from '@/components/shared/MoneyValue';
import { Card, CardContent, SubCard } from '@/components/ui/card';
import type { BalanceTimelineOut, TransfersSummaryOut } from '@/types/reports';

interface BalanceTimelineCardProps {
  timeline: BalanceTimelineOut;
  transfersSummary: TransfersSummaryOut;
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
          className="relative flex flex-1 flex-col justify-between gap-4 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-xl cursor-pointer group"
        >
          {/* Linha conectora vertical centralizada atrás dos ícones (coluna w-7 = 28px -> centro 14px) */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-4 bottom-4 left-[13px] w-0.5 bg-slate-200 dark:bg-slate-700/80"
          />

          {/* Nó 1: Saldo Inicial */}
          <div className="relative z-10 flex items-center gap-3.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-white shadow-xs ring-4 ring-[var(--surface-card)] dark:bg-blue-500">
                <Check className="h-3 w-3 stroke-[2.75]" />
              </span>
            </div>
            <div className="min-w-0">
              <MoneyValue
                cents={timeline.opening_cents}
                size="md"
                tone={timeline.opening_cents < 0 ? 'expense' : 'default'}
                className="truncate text-[15px] leading-tight"
              />
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Inicial
              </p>
            </div>
          </div>

          {/* Nó 2: Saldo Atual (Destaque Principal em SubCard) */}
          <div className="relative z-10 flex items-center gap-3">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-100 ring-4 ring-[var(--surface-card)] transition-transform group-hover:scale-105 dark:bg-blue-950/90">
              <span className="h-3.5 w-3.5 rounded-full bg-blue-600 shadow-xs dark:bg-blue-400" />
            </div>
            <SubCard className="min-w-0 flex-1 px-3 py-2.5 transition-colors group-hover:border-blue-500/30">
              <MoneyValue
                cents={timeline.current_cents}
                size="lg"
                tone={timeline.current_cents < 0 ? 'expense' : 'default'}
                animateReveal={true}
                className="max-w-full truncate text-2xl leading-tight"
              />
              <p className="mt-0.5 text-xs font-medium text-[var(--text-secondary)]">
                Saldo atual
              </p>
            </SubCard>
          </div>

          {/* Nó 3: Saldo Previsto */}
          <div className="relative z-10 flex items-center gap-3.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center">
              <span className="flex h-5 w-5 items-center justify-center rounded-full border border-slate-300 bg-[var(--surface-card)] text-slate-500 ring-4 ring-[var(--surface-card)] dark:border-slate-600 dark:text-slate-400">
                <Clock className="h-3 w-3" />
              </span>
            </div>
            <div className="min-w-0">
              <MoneyValue
                cents={timeline.projected_cents}
                size="md"
                tone={timeline.projected_cents < 0 ? 'expense' : 'default'}
                className="truncate text-[15px] leading-tight"
              />
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Previsto
              </p>
            </div>
          </div>
        </div>

        {(hasSaved || hasWithdrawal) && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-hairline)] pt-3">
            {hasSaved && (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300"
                title="Transferências para contas fora do saldo geral"
              >
                <PiggyBank className="h-3 w-3 shrink-0" />
                <span>Poupado:</span>
                <MoneyValue
                  cents={transfersSummary.saved_cents}
                  size="xs"
                  tone="inherit"
                  className="text-[11px]"
                />
              </span>
            )}
            {hasWithdrawal && (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-950/70 dark:text-amber-300"
                title="Resgates vindos de contas fora do saldo geral"
              >
                <ArrowDownLeft className="h-3 w-3 shrink-0" />
                <span>Resgate:</span>
                <MoneyValue
                  cents={transfersSummary.withdrawal_cents}
                  size="xs"
                  tone="inherit"
                  className="text-[11px]"
                />
              </span>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
