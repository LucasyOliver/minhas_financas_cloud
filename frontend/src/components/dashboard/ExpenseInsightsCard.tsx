import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Minus,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { formatMoneyMasked, MoneyValue } from '@/components/shared/MoneyValue';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  SubCard,
} from '@/components/ui/card';
import { formatPercentBR } from '@/lib/currency';
import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';
import type { ExpenseInsightsOut } from '@/types/reports';

interface ExpenseInsightsCardProps {
  data: ExpenseInsightsOut;
}

function formatDayMonthBR(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

function formatFullDateBR(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function ExpenseDeltaPill({
  percent,
  suffix,
  hidePercent,
}: {
  percent: number | null;
  suffix: string;
  hidePercent: boolean;
}) {
  if (percent === null || !Number.isFinite(percent)) {
    return (
      <span className="inline-flex items-center rounded-full bg-slate-200/70 px-2 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
        Sem base {suffix}
      </span>
    );
  }

  if (hidePercent) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full bg-slate-200/70 px-2 py-0.5 text-[10px] font-medium tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300"
        title="Variação oculta no modo privado"
      >
        <Minus className="h-2.5 w-2.5 shrink-0" />
        <span>••% {suffix}</span>
      </span>
    );
  }

  const isHigher = percent > 0;
  const isLower = percent < 0;
  const formatted = `${isHigher ? '+' : isLower ? '-' : ''}${formatPercentBR(Math.abs(percent))}`;

  // Para despesas: cair (<= 0%) é positivo (verde); subir (> 0%) é alerta (vermelho)
  const pillTone = isHigher
    ? 'bg-red-500/12 text-red-700 dark:bg-red-500/20 dark:text-red-300'
    : 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300';

  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-medium tabular-nums',
        pillTone,
      )}
      title={`${formatted} ${suffix}`}
    >
      {isHigher ? (
        <ArrowUpRight className="h-3 w-3 shrink-0" />
      ) : isLower ? (
        <ArrowDownRight className="h-3 w-3 shrink-0" />
      ) : (
        <Minus className="h-2.5 w-2.5 shrink-0" />
      )}
      <span className="truncate">
        {formatted} {suffix}
      </span>
    </span>
  );
}

export function ExpenseInsightsCard({ data }: ExpenseInsightsCardProps) {
  const navigate = useNavigate();
  const { privacyMode, showPercentagesInPrivacy } = useAppState();
  const hidePercent = privacyMode && !showPercentagesInPrivacy;

  const refDayMonth = formatDayMonthBR(data.reference_date);
  const refFullDate = formatFullDateBR(data.reference_date);

  const todayLabel = data.is_current_month ? 'Hoje' : `No dia ${refDayMonth}`;

  return (
    <Card className="flex h-full flex-col">
      <CardHeader className="pb-2">
        <CardTitle className="truncate">Dados sobre despesas</CardTitle>
        {!data.is_current_month && (
          <Badge
            variant="secondary"
            className="inline-flex shrink-0 items-center gap-1 text-[11px]"
            title={`Data de referência: ${refFullDate}`}
          >
            <CalendarDays className="h-3 w-3" />
            <span>Ref. {refDayMonth}</span>
          </Badge>
        )}
      </CardHeader>

      <CardContent className="flex flex-1 flex-col justify-between gap-3 pt-1">
        {/* Grid 2x2 de SubCards compactos */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {/* 1. Hoje */}
          <SubCard className="flex flex-col justify-between gap-2 p-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--text-secondary)]">
                {todayLabel}
              </p>
              <div
                className="mt-1 truncate"
                title={formatMoneyMasked(data.today_cents, privacyMode)}
              >
                <MoneyValue
                  cents={data.today_cents}
                  size="md"
                  tone={data.today_cents > 0 ? 'expense' : 'default'}
                  className="max-w-full truncate"
                />
              </div>
            </div>
            <div>
              <ExpenseDeltaPill
                percent={data.today_vs_yesterday_percent}
                suffix="vs. ontem"
                hidePercent={hidePercent}
              />
            </div>
          </SubCard>

          {/* 2. Ontem */}
          <SubCard className="flex flex-col justify-between gap-2 p-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--text-secondary)]">
                Ontem
              </p>
              <div
                className="mt-1 truncate"
                title={formatMoneyMasked(data.yesterday_cents, privacyMode)}
              >
                <MoneyValue
                  cents={data.yesterday_cents}
                  size="md"
                  tone="default"
                  className="max-w-full truncate"
                />
              </div>
            </div>
            <p className="text-[10px] font-medium text-[var(--text-secondary)]">
              Dia anterior de referência
            </p>
          </SubCard>

          {/* 3. Esta semana */}
          <SubCard className="flex flex-col justify-between gap-2 p-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--text-secondary)]">
                Esta semana
              </p>
              <div
                className="mt-1 truncate"
                title={formatMoneyMasked(data.this_week_cents, privacyMode)}
              >
                <MoneyValue
                  cents={data.this_week_cents}
                  size="md"
                  tone={data.this_week_cents > 0 ? 'expense' : 'default'}
                  className="max-w-full truncate"
                />
              </div>
            </div>
            <div>
              <ExpenseDeltaPill
                percent={data.this_week_vs_previous_percent}
                suffix="vs. semana ant."
                hidePercent={hidePercent}
              />
            </div>
          </SubCard>

          {/* 4. Este mês */}
          <SubCard className="flex flex-col justify-between gap-2 p-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--text-secondary)]">
                Este mês
              </p>
              <div
                className="mt-1 truncate"
                title={formatMoneyMasked(data.this_month_cents, privacyMode)}
              >
                <MoneyValue
                  cents={data.this_month_cents}
                  size="md"
                  tone={data.this_month_cents > 0 ? 'expense' : 'default'}
                  className="max-w-full truncate"
                />
              </div>
            </div>
            <div>
              <ExpenseDeltaPill
                percent={data.this_month_vs_previous_percent}
                suffix="vs. mês ant."
                hidePercent={hidePercent}
              />
            </div>
          </SubCard>
        </div>

        {/* Rodapé discreto: Média diária + link Ver despesas */}
        <SubCard className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
          <div
            className="flex min-w-0 items-baseline gap-2"
            title={`Média diária no período: ${formatMoneyMasked(data.daily_average_cents, privacyMode)}`}
          >
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              Média diária no período
            </span>
            <MoneyValue
              cents={data.daily_average_cents}
              size="sm"
              tone="default"
            />
          </div>

          <button
            type="button"
            onClick={() => navigate('/transactions?type=expense')}
            className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-red-600 transition-colors hover:bg-red-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-red-400 dark:hover:bg-red-500/15 cursor-pointer"
          >
            <span>Ver despesas</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </SubCard>
      </CardContent>
    </Card>
  );
}
