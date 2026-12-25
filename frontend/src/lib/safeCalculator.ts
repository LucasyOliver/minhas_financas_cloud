/**
 * Avaliador aritmético determinístico e seguro para a Calculadora Flutuante.
 * Não utiliza eval(), new Function() ou qualquer execução dinâmica de código.
 */

export type CalcOperator = '+' | '-' | '*' | '/';

export interface CalculatorState {
  /** Valor textual atual digitado/exibido (formato interno com '.' decimal) */
  display: string;
  /** Operando acumulado à esquerda de uma operação binária pendente */
  accumulator: number | null;
  /** Operador binário pendente */
  operator: CalcOperator | null;
  /** Indica se o próximo dígito deve iniciar um novo número */
  waitingForOperand: boolean;
  /** Última operação concluída para repetir com '=' sucessivos */
  lastOperator: CalcOperator | null;
  lastOperand: number | null;
  /** Expressão resumida exibida no visor superior */
  expression: string;
  /** Mensagem de erro aritmético (ex.: divisão por zero) */
  error: string | null;
}

const MAX_INPUT_DIGITS = 14;

export const OPERATOR_SYMBOLS: Record<CalcOperator, string> = {
  '+': '+',
  '-': '−',
  '*': '×',
  '/': '÷',
};

export const INITIAL_CALCULATOR_STATE: CalculatorState = {
  display: '0',
  accumulator: null,
  operator: null,
  waitingForOperand: false,
  lastOperator: null,
  lastOperand: null,
  expression: '',
  error: null,
};

function sanitizeNumber(value: number): number {
  if (!Number.isFinite(value)) {
    return value;
  }
  const rounded = Number(value.toPrecision(12));
  return Object.is(rounded, -0) ? 0 : rounded;
}

function numberToInternalString(value: number): string {
  const clean = sanitizeNumber(value);
  if (!Number.isFinite(clean)) {
    return '0';
  }
  if (Math.abs(clean) >= 1e13 || (clean !== 0 && Math.abs(clean) < 1e-8)) {
    return clean.toExponential(6);
  }
  return String(clean);
}

function applyBinaryOperation(
  left: number,
  right: number,
  op: CalcOperator,
): { ok: true; value: number } | { ok: false; error: string } {
  switch (op) {
    case '+':
      return { ok: true, value: sanitizeNumber(left + right) };
    case '-':
      return { ok: true, value: sanitizeNumber(left - right) };
    case '*':
      return { ok: true, value: sanitizeNumber(left * right) };
    case '/':
      if (right === 0) {
        return { ok: false, error: 'Divisão por zero' };
      }
      return { ok: true, value: sanitizeNumber(left / right) };
  }
}

export function formatCalculatorNumberBR(value: number): string {
  const clean = sanitizeNumber(value);
  if (!Number.isFinite(clean)) {
    return 'Erro';
  }
  if (Math.abs(clean) >= 1e13 || (clean !== 0 && Math.abs(clean) < 1e-8)) {
    return clean.toExponential(4).replace('.', ',');
  }
  return clean.toLocaleString('pt-BR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 8,
  });
}

/**
 * Formata a string interna de entrada/visor no padrão pt-BR preservando
 * vírgula ou zeros decimais enquanto o usuário ainda está digitando.
 */
export function formatCalculatorDisplayBR(
  display: string,
  error: string | null,
): string {
  if (error) {
    return error;
  }
  if (!display) {
    return '0';
  }
  if (display.includes('e') || display.includes('E')) {
    return display.replace('.', ',');
  }

  const isNegative = display.startsWith('-');
  const unsigned = isNegative ? display.slice(1) : display;
  const hasDot = unsigned.includes('.');
  const [intPartRaw, decPart = ''] = unsigned.split('.');

  const intDigits = intPartRaw || '0';
  const intFormatted = intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const sign = isNegative ? '-' : '';

  if (hasDot) {
    return `${sign}${intFormatted},${decPart}`;
  }
  return `${sign}${intFormatted}`;
}

/**
 * Formata o valor numérico atual para cópia no formato monetário pt-BR (ex.: "1.250,50").
 */
export function formatCalculatorCopyValue(state: CalculatorState): string | null {
  if (state.error) {
    return null;
  }
  const numeric = Number.parseFloat(state.display);
  if (!Number.isFinite(numeric)) {
    return null;
  }
  const clean = sanitizeNumber(numeric);
  return clean.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function inputDigit(
  state: CalculatorState,
  digit: string,
): CalculatorState {
  if (!/^[0-9]$/.test(digit)) {
    return state;
  }

  if (state.error) {
    return {
      ...INITIAL_CALCULATOR_STATE,
      display: digit,
    };
  }

  if (state.waitingForOperand) {
    return {
      ...state,
      display: digit,
      waitingForOperand: false,
      expression:
        state.operator === null ? '' : state.expression,
    };
  }

  const digitCount = state.display.replace(/[^0-9]/g, '').length;
  if (digitCount >= MAX_INPUT_DIGITS) {
    return state;
  }

  if (state.display === '0') {
    return { ...state, display: digit };
  }
  if (state.display === '-0') {
    return { ...state, display: `-${digit}` };
  }

  return { ...state, display: `${state.display}${digit}` };
}

export function inputDecimal(state: CalculatorState): CalculatorState {
  if (state.error) {
    return {
      ...INITIAL_CALCULATOR_STATE,
      display: '0.',
    };
  }

  if (state.waitingForOperand) {
    return {
      ...state,
      display: '0.',
      waitingForOperand: false,
      expression:
        state.operator === null ? '' : state.expression,
    };
  }

  if (state.display.includes('.')) {
    return state;
  }

  return {
    ...state,
    display: `${state.display}.`,
  };
}

export function inputOperator(
  state: CalculatorState,
  nextOp: CalcOperator,
): CalculatorState {
  if (state.error) {
    return state;
  }

  const currentVal = Number.parseFloat(state.display);
  if (!Number.isFinite(currentVal)) {
    return state;
  }

  // Trocar operador pendente antes de digitar o próximo operando
  if (state.operator !== null && state.waitingForOperand && state.accumulator !== null) {
    return {
      ...state,
      operator: nextOp,
      expression: `${formatCalculatorNumberBR(state.accumulator)} ${OPERATOR_SYMBOLS[nextOp]}`,
    };
  }

  if (state.accumulator === null || state.operator === null) {
    const clean = sanitizeNumber(currentVal);
    return {
      ...state,
      accumulator: clean,
      operator: nextOp,
      waitingForOperand: true,
      lastOperator: null,
      lastOperand: null,
      expression: `${formatCalculatorNumberBR(clean)} ${OPERATOR_SYMBOLS[nextOp]}`,
    };
  }

  const computed = applyBinaryOperation(
    state.accumulator,
    currentVal,
    state.operator,
  );
  if (!computed.ok) {
    return {
      ...INITIAL_CALCULATOR_STATE,
      error: computed.error,
      expression: `${formatCalculatorNumberBR(state.accumulator)} ${OPERATOR_SYMBOLS[state.operator]} ${formatCalculatorNumberBR(currentVal)}`,
    };
  }

  return {
    ...state,
    display: numberToInternalString(computed.value),
    accumulator: computed.value,
    operator: nextOp,
    waitingForOperand: true,
    lastOperator: null,
    lastOperand: null,
    expression: `${formatCalculatorNumberBR(computed.value)} ${OPERATOR_SYMBOLS[nextOp]}`,
  };
}

export function inputPercent(state: CalculatorState): CalculatorState {
  if (state.error) {
    return state;
  }

  const currentVal = Number.parseFloat(state.display);
  if (!Number.isFinite(currentVal)) {
    return state;
  }

  let percentVal: number;
  if (
    state.accumulator !== null &&
    (state.operator === '+' || state.operator === '-')
  ) {
    // Em adição/subtração: 200 + 10% => 200 + 20
    percentVal = sanitizeNumber((state.accumulator * currentVal) / 100);
  } else {
    // Em multiplicação/divisão ou isolado: 50% => 0,5
    percentVal = sanitizeNumber(currentVal / 100);
  }

  const nextExpression =
    state.accumulator !== null && state.operator !== null
      ? `${formatCalculatorNumberBR(state.accumulator)} ${OPERATOR_SYMBOLS[state.operator]} ${formatCalculatorNumberBR(percentVal)}`
      : `${formatCalculatorNumberBR(currentVal)}%`;

  return {
    ...state,
    display: numberToInternalString(percentVal),
    waitingForOperand: false,
    expression: nextExpression,
  };
}

export function toggleSign(state: CalculatorState): CalculatorState {
  if (state.error) {
    return state;
  }
  if (state.display === '0' || state.display === '0.') {
    return state;
  }
  if (state.display.startsWith('-')) {
    return { ...state, display: state.display.slice(1) };
  }
  return { ...state, display: `-${state.display}` };
}

export function backspace(state: CalculatorState): CalculatorState {
  if (state.error) {
    return INITIAL_CALCULATOR_STATE;
  }
  if (state.waitingForOperand) {
    return state;
  }
  if (
    state.display.length <= 1 ||
    (state.display.length === 2 && state.display.startsWith('-'))
  ) {
    return { ...state, display: '0' };
  }
  const sliced = state.display.slice(0, -1);
  return {
    ...state,
    display: sliced === '-' ? '0' : sliced,
  };
}

export function evaluateEquals(state: CalculatorState): CalculatorState {
  if (state.error) {
    return INITIAL_CALCULATOR_STATE;
  }

  const currentVal = Number.parseFloat(state.display);
  if (!Number.isFinite(currentVal)) {
    return state;
  }

  // Caso 1: há operação pendente
  if (state.operator !== null && state.accumulator !== null) {
    const rightOperand = state.waitingForOperand
      ? state.accumulator
      : currentVal;
    const computed = applyBinaryOperation(
      state.accumulator,
      rightOperand,
      state.operator,
    );
    const expr = `${formatCalculatorNumberBR(state.accumulator)} ${OPERATOR_SYMBOLS[state.operator]} ${formatCalculatorNumberBR(rightOperand)} =`;

    if (!computed.ok) {
      return {
        ...INITIAL_CALCULATOR_STATE,
        error: computed.error,
        expression: expr,
      };
    }

    return {
      display: numberToInternalString(computed.value),
      accumulator: null,
      operator: null,
      waitingForOperand: true,
      lastOperator: state.operator,
      lastOperand: rightOperand,
      expression: expr,
      error: null,
    };
  }

  // Caso 2: repetir última operação ao apertar '=' novamente
  if (state.lastOperator !== null && state.lastOperand !== null) {
    const computed = applyBinaryOperation(
      currentVal,
      state.lastOperand,
      state.lastOperator,
    );
    const expr = `${formatCalculatorNumberBR(currentVal)} ${OPERATOR_SYMBOLS[state.lastOperator]} ${formatCalculatorNumberBR(state.lastOperand)} =`;

    if (!computed.ok) {
      return {
        ...INITIAL_CALCULATOR_STATE,
        error: computed.error,
        expression: expr,
      };
    }

    return {
      display: numberToInternalString(computed.value),
      accumulator: null,
      operator: null,
      waitingForOperand: true,
      lastOperator: state.lastOperator,
      lastOperand: state.lastOperand,
      expression: expr,
      error: null,
    };
  }

  return state;
}

export function clearCalculator(): CalculatorState {
  return INITIAL_CALCULATOR_STATE;
}
