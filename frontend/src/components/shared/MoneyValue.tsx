import * as React from 'react';

import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';

const brlDigitsFormatter = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export type MoneyTone =
  | 'default'
  | 'auto'
  | 'income'
  | 'expense'
  | 'balance'
  | 'muted'
  | 'inherit';

export type MoneySize = 'xs' | 'sm' | 'md' | 'lg' | 'hero';

export interface MoneyValueProps {
  cents: number;
  signed?: boolean;
  showNegativeSign?: boolean;
  tone?: MoneyTone;
  size?: MoneySize;
  masked?: boolean;
  animateReveal?: boolean;
  className?: string;
}

export interface FormatMoneyMaskedOptions {
  signed?: boolean;
  showNegativeSign?: boolean;
}

const SIZE_CLASSES: Record<MoneySize, string> = {
  xs: 'text-xs',
  sm: 'text-sm',
  md: 'text-base',
  lg: 'text-xl',
  hero: 'text-2xl sm:text-3xl',
};

function formatAbsoluteDigits(cents: number): string {
  const safeCents = Number.isFinite(cents) ? cents : 0;
  return brlDigitsFormatter.format(Math.abs(safeCents) / 100);
}

function resolveSign(
  cents: number,
  signed: boolean,
  showNegativeSign: boolean,
): '' | '+' | '-' {
  const safeCents = Number.isFinite(cents) ? cents : 0;
  if (safeCents < 0) {
    return showNegativeSign ? '-' : '';
  }
  if (signed && safeCents > 0) {
    return '+';
  }
  return '';
}

function resolveToneClass(
  tone: MoneyTone,
  cents: number,
  isMasked: boolean,
): string {
  const safeCents = Number.isFinite(cents) ? cents : 0;

  switch (tone) {
    case 'inherit':
      return '';
    case 'muted':
      return 'text-[var(--text-secondary)]';
    case 'income':
      return 'text-emerald-600 dark:text-emerald-400';
    case 'expense':
      return 'text-red-600 dark:text-red-400';
    case 'balance':
      if (isMasked) {
        return 'text-slate-600 dark:text-slate-300';
      }
      return safeCents < 0
        ? 'text-red-600 dark:text-red-400'
        : 'text-blue-600 dark:text-blue-400';
    case 'auto':
      if (isMasked) {
        return 'text-slate-600 dark:text-slate-300';
      }
      if (safeCents > 0) {
        return 'text-emerald-600 dark:text-emerald-400';
      }
      if (safeCents < 0) {
        return 'text-red-600 dark:text-red-400';
      }
      return 'text-slate-700 dark:text-slate-300';
    case 'default':
    default:
      return 'text-slate-900 dark:text-slate-100';
  }
}

/**
 * Formata um valor em centavos para string BRL respeitando o Modo Privado.
 * Ideal para tooltips de gráficos (Recharts), opções `<option>` e strings puras.
 */
export function formatMoneyMasked(
  cents: number,
  privacyMode: boolean,
  options?: FormatMoneyMaskedOptions,
): string {
  if (privacyMode) {
    return 'R$ ••••';
  }
  const signed = options?.signed ?? false;
  const showNegativeSign = options?.showNegativeSign ?? true;
  const sign = resolveSign(cents, signed, showNegativeSign);
  return `${sign}R$ ${formatAbsoluteDigits(cents)}`;
}

export function MoneyValue({
  cents,
  signed = false,
  showNegativeSign = true,
  tone = 'default',
  size = 'md',
  masked,
  animateReveal = true,
  className,
}: MoneyValueProps) {
  const { privacyMode } = useAppState();
  const isMasked = masked ?? privacyMode;

  const prevMaskedRef = React.useRef<boolean>(isMasked);
  const [justRevealed, setJustRevealed] = React.useState<boolean>(false);

  React.useEffect(() => {
    const wasMasked = prevMaskedRef.current;
    prevMaskedRef.current = isMasked;

    if (animateReveal && wasMasked && !isMasked) {
      setJustRevealed(true);
      const timer = window.setTimeout(() => setJustRevealed(false), 260);
      return () => window.clearTimeout(timer);
    }

    if (isMasked) {
      setJustRevealed(false);
    }

    return undefined;
  }, [animateReveal, isMasked]);

  const toneClass = resolveToneClass(tone, cents, isMasked);

  if (isMasked) {
    return (
      <span
        aria-label="Valor oculto"
        className={cn(
          'inline-flex items-baseline whitespace-nowrap select-none',
          SIZE_CLASSES[size],
          toneClass,
          className,
        )}
      >
        <span
          aria-hidden="true"
          className="mr-1 text-[0.72em] font-medium opacity-75"
        >
          R$
        </span>
        <span
          aria-hidden="true"
          className="font-semibold tabular-nums tracking-[0.12em]"
        >
          ••••
        </span>
      </span>
    );
  }

  const sign = resolveSign(cents, signed, showNegativeSign);
  const digits = formatAbsoluteDigits(cents);

  return (
    <span
      className={cn(
        'inline-flex items-baseline whitespace-nowrap',
        SIZE_CLASSES[size],
        toneClass,
        justRevealed && 'mf-money-reveal',
        className,
      )}
    >
      <span className="mr-1 text-[0.72em] font-medium opacity-75">
        {sign ? `${sign}R$` : 'R$'}
      </span>
      <span className="font-semibold tabular-nums tracking-tight">
        {digits}
      </span>
    </span>
  );
}
