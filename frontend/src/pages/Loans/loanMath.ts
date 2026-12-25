import { formatPercentBR } from '@/lib/currency';
import type { LoanCetMode, LoanOut } from '@/types/loans';

export function parsePercentToBps(raw: string): number | null | 'invalid' {
  const cleaned = raw.trim().replace(/%/g, '').replace(/\s/g, '');
  if (!cleaned) return null;
  const normalized = cleaned.includes(',')
    ? cleaned.replace(/\./g, '').replace(',', '.')
    : cleaned;
  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return 'invalid';
  return Math.round(parsed * 100);
}

export function bpsToInputString(bps: number): string {
  const pct = bps / 100;
  return pct
    .toLocaleString('pt-BR', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    })
    .replace(/\./g, '');
}

export interface LoanSchedulePreview {
  cetMonthlyBps: number | null;
  cetAnnualBps: number | null;
  installmentCents: number;
  totalExpectedCents: number;
  totalInterestCents: number;
}

/**
 * Espelha `round()` do Python (round-half-to-even) para paridade 1:1
 * com `calculate_loan_schedule` do backend em centavos e basis points.
 */
function roundHalfToEven(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const floored = Math.floor(value);
  const diff = value - floored;
  if (diff < 0.5) return floored;
  if (diff > 0.5) return floored + 1;
  return floored % 2 === 0 ? floored : floored + 1;
}

/**
 * Espelha exatamente `calculate_loan_schedule` do backend (Tabela Price +
 * conversão de CET mensal <-> anual + suporte a override manual do total).
 */
export function calculateLoanSchedule({
  principalCents,
  installmentsCount,
  cetMode = 'monthly',
  cetRateBps = null,
  totalExpectedCentsOverride = null,
}: {
  principalCents: number;
  installmentsCount: number;
  cetMode?: LoanCetMode;
  cetRateBps?: number | null;
  totalExpectedCentsOverride?: number | null;
}): LoanSchedulePreview {
  const safePrincipal = Math.max(0, roundHalfToEven(principalCents));
  const safeCount = Math.max(1, Math.floor(installmentsCount));

  let iMonthly = 0;
  let cetMonthlyBps: number | null = null;
  let cetAnnualBps: number | null = null;

  if (cetRateBps === null || cetRateBps === undefined) {
    iMonthly = 0;
    cetMonthlyBps = null;
    cetAnnualBps = null;
  } else if (cetRateBps <= 0) {
    iMonthly = 0;
    cetMonthlyBps = 0;
    cetAnnualBps = 0;
  } else if (cetMode === 'monthly') {
    iMonthly = cetRateBps / 10000;
    const iAnnual = Math.pow(1 + iMonthly, 12) - 1;
    cetMonthlyBps = roundHalfToEven(iMonthly * 10000);
    cetAnnualBps = roundHalfToEven(iAnnual * 10000);
  } else {
    const iAnnual = cetRateBps / 10000;
    iMonthly = Math.pow(1 + iAnnual, 1 / 12) - 1;
    cetMonthlyBps = roundHalfToEven(iMonthly * 10000);
    cetAnnualBps = roundHalfToEven(iAnnual * 10000);
  }

  if (safePrincipal <= 0) {
    return {
      cetMonthlyBps,
      cetAnnualBps,
      installmentCents: 0,
      totalExpectedCents: 0,
      totalInterestCents: 0,
    };
  }

  let totalExpectedCents: number;
  let installmentCents: number;

  if (
    totalExpectedCentsOverride !== null &&
    totalExpectedCentsOverride !== undefined
  ) {
    totalExpectedCents = Math.max(0, roundHalfToEven(totalExpectedCentsOverride));
    installmentCents = roundHalfToEven(totalExpectedCents / safeCount);
  } else if (iMonthly <= 0) {
    totalExpectedCents = safePrincipal;
    installmentCents = roundHalfToEven(totalExpectedCents / safeCount);
  } else {
    const factor = Math.pow(1 + iMonthly, safeCount);
    const pmt = (safePrincipal * (iMonthly * factor)) / (factor - 1);
    const pmtRounded = roundHalfToEven(pmt);
    if (pmtRounded * safeCount >= safePrincipal) {
      installmentCents = pmtRounded;
      totalExpectedCents = installmentCents * safeCount;
    } else {
      totalExpectedCents = safePrincipal;
      installmentCents = roundHalfToEven(totalExpectedCents / safeCount);
    }
  }

  return {
    cetMonthlyBps,
    cetAnnualBps,
    installmentCents,
    totalExpectedCents,
    totalInterestCents: Math.max(0, totalExpectedCents - safePrincipal),
  };
}

/**
 * Formata o resumo de CET (mensal + anual equivalente) respeitando o modo
 * privacidade (`hidePercent`).
 */
export function formatLoanCetSummary(
  loan: Pick<
    LoanOut,
    'cet_mode' | 'interest_rate_bps' | 'cet_monthly_bps' | 'cet_annual_bps'
  >,
  hidePercent: boolean,
): string | null {
  const hasCet =
    (loan.interest_rate_bps !== null && loan.interest_rate_bps > 0) ||
    (loan.cet_monthly_bps !== null && loan.cet_monthly_bps > 0) ||
    (loan.cet_annual_bps !== null && loan.cet_annual_bps > 0);

  if (!hasCet) return null;

  if (hidePercent) {
    return loan.cet_mode === 'annual'
      ? 'CET ••% a.a. (••% a.m.)'
      : 'CET ••% a.m. (••% a.a.)';
  }

  const monthlyBps = loan.cet_monthly_bps ?? loan.interest_rate_bps ?? 0;
  const annualBps = loan.cet_annual_bps;

  const monthlyLabel = `${formatPercentBR(monthlyBps / 100)} a.m.`;
  const annualLabel =
    annualBps !== null ? `${formatPercentBR(annualBps / 100)} a.a.` : null;

  if (loan.cet_mode === 'annual' && annualLabel) {
    return `CET ${annualLabel} (${monthlyLabel})`;
  }
  if (annualLabel) {
    return `CET ${monthlyLabel} (${annualLabel})`;
  }
  return `CET ${monthlyLabel}`;
}

export function getLoanTransactionsUrl(
  loan: Pick<LoanOut, 'direction' | 'category_id'>,
): string {
  const params = new URLSearchParams();
  params.set('type', loan.direction === 'lent' ? 'income' : 'expense');
  if (loan.category_id !== null) {
    params.set('category_id', String(loan.category_id));
  }
  return `/transactions?${params.toString()}`;
}
