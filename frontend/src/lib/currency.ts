const brlFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

/**
 * Formata um valor inteiro em centavos para moeda BRL (ex.: 123456 -> "R$ 1.234,56").
 */
export function formatCentsToBRL(cents: number): string {
  const isNegative = cents < 0;
  const formatted = brlFormatter.format(Math.abs(cents) / 100);
  return isNegative ? `-${formatted}` : formatted;
}

/**
 * Converte uma string digitada pelo usuário (ex.: "1.234,56" ou "-94,05") para centavos inteiros.
 */
export function parseBRLToCents(raw: string): number {
  const cleaned = raw.trim().replace(/R\$\s?/g, '').replace(/\s/g, '');
  if (!cleaned) return 0;

  const isNegative = cleaned.startsWith('-');
  const unsigned = cleaned.replace(/^[+-]/, '');

  let normalized: string;
  if (unsigned.includes(',')) {
    normalized = unsigned.replace(/\./g, '').replace(',', '.');
  } else {
    normalized = unsigned;
  }

  const parsed = Number.parseFloat(normalized);
  if (Number.isNaN(parsed)) return 0;

  const cents = Math.round(parsed * 100);
  return isNegative ? -cents : cents;
}

/**
 * Converte centavos inteiros para string editável em input (ex.: 123456 -> "1234,56").
 */
export function centsToInputString(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',');
}

/**
 * Formata um percentual na escala 0..100 em padrão pt-BR com até 2 casas decimais
 * (ex.: 52.21 -> "52,21%", 50 -> "50%", 7.5 -> "7,5%").
 */
export function formatPercentBR(percent: number): string {
  const safeValue = !Number.isFinite(percent) || percent === 0 ? 0 : percent;
  return `${safeValue.toLocaleString('pt-BR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}%`;
}

export const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
] as const;
