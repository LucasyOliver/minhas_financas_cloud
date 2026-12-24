import { formatCentsToBRL } from '@/lib/currency';

/**
 * Formata um valor percentual na escala 0..100 no padrão pt-BR com vírgula decimal.
 * Ex.: 52.21 -> "52,21%", 52.2 -> "52,2%", 52 -> "52%".
 */
export function formatPercentBR(value: number, maxDecimals = 2): string {
  if (!Number.isFinite(value)) {
    return '0%';
  }
  const normalized = Object.is(value, -0) ? 0 : value;
  const formatted = normalized.toLocaleString('pt-BR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
  return `${formatted}%`;
}

/**
 * Formata centavos em moeda BRL compacta para espaços reduzidos (ex.: tiles do Treemap).
 * Ex.: 245000 -> "R$ 2,5 mil", 85000 -> "R$ 850,00".
 */
export function formatCompactBRL(cents: number): string {
  const reais = cents / 100;
  const abs = Math.abs(reais);
  const sign = reais < 0 ? '-' : '';

  if (abs >= 1_000_000) {
    const val = (abs / 1_000_000).toLocaleString('pt-BR', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 1,
    });
    return `${sign}R$ ${val} mi`;
  }

  if (abs >= 10_000) {
    const val = (abs / 1_000).toLocaleString('pt-BR', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 1,
    });
    return `${sign}R$ ${val} mil`;
  }

  return formatCentsToBRL(cents);
}
