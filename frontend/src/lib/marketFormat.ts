import type {
  IndicatorCategory,
  IndicatorPeriod,
  QuoteCode,
} from '@/types/market';

export const CATEGORY_LABELS: Record<IndicatorCategory, string> = {
  juros: 'Juros',
  inflacao: 'Inflação',
  cambio: 'Câmbio',
};

export const PERIOD_LABELS: Record<IndicatorPeriod, string> = {
  '3m': '3 meses',
  '6m': '6 meses',
  '1y': '1 ano',
  '5y': '5 anos',
};

export function formatIndicatorNumber(
  value: number | null,
  unit: string,
): string {
  if (value === null || !Number.isFinite(value)) {
    return '—';
  }
  const decimals = unit === 'R$' ? 4 : 2;
  return value.toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatIndicatorValue(
  value: number | null,
  unit: string,
): string {
  if (value === null || !Number.isFinite(value)) {
    return '—';
  }
  const formatted = formatIndicatorNumber(value, unit);
  if (unit === 'R$') {
    return `R$ ${formatted}`;
  }
  return `${formatted} ${unit}`;
}

export function formatIndicatorAxisTick(value: number, unit: string): string {
  if (!Number.isFinite(value)) {
    return '';
  }
  if (unit === 'R$') {
    return `R$ ${value.toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  return `${value.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
}

export function formatIndicatorVariation(
  variation: number | null,
  variationUnit: string,
): string {
  if (variation === null || !Number.isFinite(variation)) {
    return '—';
  }
  const normalized = Math.abs(variation) < 0.00005 ? 0 : variation;
  const sign = normalized > 0 ? '+' : normalized < 0 ? '-' : '';
  const absFormatted = Math.abs(normalized).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (variationUnit === '%') {
    return `${sign}${absFormatted}%`;
  }
  return `${sign}${absFormatted} ${variationUnit}`;
}

export function formatQuotePrice(
  price: number | null,
  code: QuoteCode,
  unit: string,
): string {
  if (price === null || !Number.isFinite(price)) {
    return '—';
  }
  if (unit === 'pts' || code === 'IBOV') {
    return `${Math.round(price).toLocaleString('pt-BR')} pts`;
  }
  return `R$ ${price.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatQuoteChange(changePercent: number | null): string {
  if (changePercent === null || !Number.isFinite(changePercent)) {
    return '—';
  }
  const normalized = Math.abs(changePercent) < 0.00005 ? 0 : changePercent;
  const sign = normalized > 0 ? '+' : normalized < 0 ? '-' : '';
  const absFormatted = Math.abs(normalized).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sign}${absFormatted}%`;
}

export function formatIsoDateBR(isoDate: string | null): string {
  if (!isoDate) {
    return '—';
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) {
    return isoDate;
  }
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function formatChartAxisDate(
  isoDate: string,
  useDayMonth: boolean,
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) {
    return isoDate;
  }
  const [, year, month, day] = match;
  if (useDayMonth) {
    return `${day}/${month}`;
  }
  return `${month}/${year.slice(-2)}`;
}

export function formatFetchedAtBR(isoDatetime: string | null): string {
  if (!isoDatetime) {
    return '—';
  }
  const parsed = new Date(isoDatetime);
  if (Number.isNaN(parsed.getTime())) {
    return isoDatetime;
  }
  return parsed.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
