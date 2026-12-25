import * as React from 'react';
import {
  Calculator,
  Check,
  Copy,
  Delete,
  GripHorizontal,
  X,
} from 'lucide-react';

import { useToast } from '@/components/shared/ToastProvider';
import {
  backspace,
  clearCalculator,
  evaluateEquals,
  formatCalculatorCopyValue,
  formatCalculatorDisplayBR,
  INITIAL_CALCULATOR_STATE,
  inputDecimal,
  inputDigit,
  inputOperator,
  inputPercent,
  toggleSign,
  type CalcOperator,
  type CalculatorState,
} from '@/lib/safeCalculator';
import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';

const PANEL_WIDTH = 280;
const VIEWPORT_MARGIN = 10;
const ESTIMATED_PANEL_HEIGHT = 420;
const DRAWER_WIDTH = 576;

interface Position {
  x: number;
  y: number;
}

function clampPosition(
  pos: Position,
  panelWidth: number,
  panelHeight: number,
): Position {
  const maxX = Math.max(
    VIEWPORT_MARGIN,
    window.innerWidth - panelWidth - VIEWPORT_MARGIN,
  );
  const maxY = Math.max(
    VIEWPORT_MARGIN,
    window.innerHeight - panelHeight - VIEWPORT_MARGIN,
  );
  return {
    x: Math.min(Math.max(VIEWPORT_MARGIN, pos.x), maxX),
    y: Math.min(Math.max(VIEWPORT_MARGIN, pos.y), maxY),
  };
}

function computeDefaultPosition(drawerOpen: boolean): Position {
  const width = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const preferredX =
    drawerOpen && width >= DRAWER_WIDTH + PANEL_WIDTH + 48
      ? width - DRAWER_WIDTH - PANEL_WIDTH - 20
      : width - PANEL_WIDTH - 24;
  return clampPosition(
    { x: preferredX, y: 72 },
    PANEL_WIDTH,
    ESTIMATED_PANEL_HEIGHT,
  );
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback abaixo
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function QuickCalculatorPopover() {
  const { calculatorOpen, setCalculatorOpen, transactionDrawerOpen } =
    useAppState();
  const { toast } = useToast();

  const [calcState, setCalcState] = React.useState<CalculatorState>(
    INITIAL_CALCULATOR_STATE,
  );
  const [copiedFeedback, setCopiedFeedback] = React.useState(false);
  const [isDragging, setIsDragging] = React.useState(false);
  const [position, setPosition] = React.useState<Position>(() =>
    computeDefaultPosition(false),
  );

  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const hasDraggedRef = React.useRef<boolean>(false);
  const dragOffsetRef = React.useRef<{ dx: number; dy: number }>({
    dx: 0,
    dy: 0,
  });

  // Posiciona de forma inteligente ao abrir e aplica auto-focus para teclado imediato
  React.useEffect(() => {
    if (!calculatorOpen) {
      return;
    }
    if (!hasDraggedRef.current) {
      setPosition(computeDefaultPosition(transactionDrawerOpen));
    } else {
      const rect = containerRef.current?.getBoundingClientRect();
      setPosition((prev) =>
        clampPosition(
          prev,
          rect?.width ?? PANEL_WIDTH,
          rect?.height ?? ESTIMATED_PANEL_HEIGHT,
        ),
      );
    }

    const frame = window.requestAnimationFrame(() => {
      containerRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [calculatorOpen, transactionDrawerOpen]);

  // Mantém a calculadora sempre dentro das bordas ao redimensionar a janela
  React.useEffect(() => {
    if (!calculatorOpen) return;

    const handleResize = () => {
      const rect = containerRef.current?.getBoundingClientRect();
      setPosition((prev) =>
        clampPosition(
          prev,
          rect?.width ?? PANEL_WIDTH,
          rect?.height ?? ESTIMATED_PANEL_HEIGHT,
        ),
      );
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [calculatorOpen]);

  const handleHeaderPointerDown = (
    event: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (event.button !== 0) return;
    event.preventDefault();
    containerRef.current?.focus();
    dragOffsetRef.current = {
      dx: event.clientX - position.x,
      dy: event.clientY - position.y,
    };
    setIsDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleHeaderPointerMove = (
    event: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (!isDragging) return;
    hasDraggedRef.current = true;
    const rect = containerRef.current?.getBoundingClientRect();
    const nextPos = clampPosition(
      {
        x: event.clientX - dragOffsetRef.current.dx,
        y: event.clientY - dragOffsetRef.current.dy,
      },
      rect?.width ?? PANEL_WIDTH,
      rect?.height ?? ESTIMATED_PANEL_HEIGHT,
    );
    setPosition(nextPos);
  };

  const handleHeaderPointerUp = (
    event: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (!isDragging) return;
    setIsDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }

    const { key } = event;

    if (key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setCalculatorOpen(false);
      return;
    }

    if (/^[0-9]$/.test(key)) {
      event.preventDefault();
      event.stopPropagation();
      setCalcState((prev) => inputDigit(prev, key));
      return;
    }

    if (key === ',' || key === '.') {
      event.preventDefault();
      event.stopPropagation();
      setCalcState((prev) => inputDecimal(prev));
      return;
    }

    if (key === '+' || key === '-' || key === '*' || key === '/') {
      event.preventDefault();
      event.stopPropagation();
      setCalcState((prev) => inputOperator(prev, key));
      return;
    }

    if (key === '%') {
      event.preventDefault();
      event.stopPropagation();
      setCalcState((prev) => inputPercent(prev));
      return;
    }

    if (key === 'Enter' || key === '=') {
      event.preventDefault();
      event.stopPropagation();
      setCalcState((prev) => evaluateEquals(prev));
      return;
    }

    if (key === 'Backspace') {
      event.preventDefault();
      event.stopPropagation();
      setCalcState((prev) => backspace(prev));
      return;
    }

    if (key === 'Delete' || key === 'c' || key === 'C') {
      event.preventDefault();
      event.stopPropagation();
      setCalcState(clearCalculator());
    }
  };

  const handleCopyValue = async () => {
    const formatted = formatCalculatorCopyValue(calcState);
    if (!formatted) {
      return;
    }
    const ok = await copyTextToClipboard(formatted);
    if (ok) {
      setCopiedFeedback(true);
      toast.success('Valor copiado para a área de transferência', formatted);
      window.setTimeout(() => setCopiedFeedback(false), 1600);
    } else {
      toast.error(
        'Não foi possível copiar o valor',
        'Verifique as permissões da área de transferência no navegador.',
      );
    }
  };

  if (!calculatorOpen) {
    return null;
  }

  const formattedDisplay = formatCalculatorDisplayBR(
    calcState.display,
    calcState.error,
  );
  const displayFontSizeClass = calcState.error
    ? 'text-lg text-red-600 dark:text-red-400'
    : formattedDisplay.length > 14
      ? 'text-xl'
      : formattedDisplay.length > 10
        ? 'text-2xl'
        : 'text-[28px]';

  const isOperatorActive = (op: CalcOperator) =>
    calcState.operator === op && calcState.waitingForOperand && !calcState.error;

  const baseKeyClass =
    'flex h-11 items-center justify-center rounded-xl text-sm font-semibold transition-colors select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 active:scale-[0.98]';
  const digitKeyClass = cn(
    baseKeyClass,
    'border border-[var(--border-hairline)] bg-[var(--surface-subcard)] text-slate-900 hover:bg-slate-200/80 dark:text-slate-100 dark:hover:bg-slate-700/80',
  );
  const utilKeyClass = cn(
    baseKeyClass,
    'border border-[var(--border-hairline)] bg-slate-100/90 text-slate-700 hover:bg-slate-200/80 dark:bg-slate-800/90 dark:text-slate-200 dark:hover:bg-slate-700/80',
  );
  const operatorKeyClass = (op: CalcOperator) =>
    cn(
      baseKeyClass,
      'border text-base',
      isOperatorActive(op)
        ? 'border-blue-600 bg-blue-600 text-white dark:border-blue-500 dark:bg-blue-500 dark:text-white'
        : 'border-blue-600/20 bg-blue-600/10 text-blue-700 hover:bg-blue-600/18 dark:border-blue-400/25 dark:bg-blue-400/15 dark:text-blue-300 dark:hover:bg-blue-400/25',
    );

  // Evita que cliques em botões da calculadora mudem foco de forma que 'Enter' re-dispare o último dígito clicado
  const keepPanelFocusOnMouseDown = (
    event: React.MouseEvent<HTMLButtonElement>,
  ) => {
    event.preventDefault();
    containerRef.current?.focus();
  };

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-label="Calculadora rápida"
      aria-modal="false"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      style={{
        left: `${position.x}px`,
        top: `${position.y}px`,
      }}
      className={cn(
        'fixed z-40 w-[280px] overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-card)] shadow-xl outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-blue-500/40 dark:shadow-2xl dark:shadow-black/50',
        isDragging && 'shadow-2xl ring-2 ring-blue-500/30',
      )}
    >
      {/* Cabeçalho arrastável */}
      <div
        onPointerDown={handleHeaderPointerDown}
        onPointerMove={handleHeaderPointerMove}
        onPointerUp={handleHeaderPointerUp}
        onPointerCancel={handleHeaderPointerUp}
        className={cn(
          'flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--surface-subcard)]/70 px-3 py-2.5 select-none touch-none',
          isDragging ? 'cursor-grabbing' : 'cursor-grab',
        )}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <GripHorizontal className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
          <Calculator className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
          <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
            Calculadora
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <kbd className="rounded border border-[var(--border-hairline)] bg-[var(--surface-card)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-secondary)]">
            Shift+K
          </kbd>
          <button
            type="button"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => setCalculatorOpen(false)}
            aria-label="Fechar calculadora"
            title="Fechar (Esc)"
            className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Visor */}
      <div className="px-3.5 pb-2 pt-3">
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)] px-3 py-2.5 text-right">
          <div
            className="min-h-[16px] truncate font-mono text-[11px] tabular-nums text-[var(--text-secondary)]"
            title={calcState.expression || undefined}
          >
            {calcState.expression || '\u00A0'}
          </div>
          <div
            aria-live="polite"
            className={cn(
              'mt-0.5 truncate font-semibold leading-tight tracking-tight tabular-nums text-slate-900 dark:text-slate-100',
              displayFontSizeClass,
            )}
            title={formattedDisplay}
          >
            {formattedDisplay}
          </div>
        </div>
      </div>

      {/* Teclado */}
      <div className="grid grid-cols-4 gap-1.5 px-3.5 pb-3 pt-1">
        <button
          type="button"
          onMouseDown={keepPanelFocusOnMouseDown}
          onClick={() => setCalcState(clearCalculator())}
          className={cn(
            utilKeyClass,
            'text-red-600 dark:text-red-400',
          )}
          title="Limpar (C)"
        >
          C
        </button>
        <button
          type="button"
          onMouseDown={keepPanelFocusOnMouseDown}
          onClick={() => setCalcState((prev) => toggleSign(prev))}
          className={utilKeyClass}
          title="Inverter sinal"
        >
          ±
        </button>
        <button
          type="button"
          onMouseDown={keepPanelFocusOnMouseDown}
          onClick={() => setCalcState((prev) => inputPercent(prev))}
          className={utilKeyClass}
          title="Percentual (%)"
        >
          %
        </button>
        <button
          type="button"
          onMouseDown={keepPanelFocusOnMouseDown}
          onClick={() => setCalcState((prev) => inputOperator(prev, '/'))}
          className={operatorKeyClass('/')}
          aria-label="Dividir"
          title="Dividir (/)"
        >
          ÷
        </button>

        {(['7', '8', '9'] as const).map((digit) => (
          <button
            key={digit}
            type="button"
            onMouseDown={keepPanelFocusOnMouseDown}
            onClick={() => setCalcState((prev) => inputDigit(prev, digit))}
            className={digitKeyClass}
          >
            {digit}
          </button>
        ))}
        <button
          type="button"
          onMouseDown={keepPanelFocusOnMouseDown}
          onClick={() => setCalcState((prev) => inputOperator(prev, '*'))}
          className={operatorKeyClass('*')}
          aria-label="Multiplicar"
          title="Multiplicar (*)"
        >
          ×
        </button>

        {(['4', '5', '6'] as const).map((digit) => (
          <button
            key={digit}
            type="button"
            onMouseDown={keepPanelFocusOnMouseDown}
            onClick={() => setCalcState((prev) => inputDigit(prev, digit))}
            className={digitKeyClass}
          >
            {digit}
          </button>
        ))}
        <button
          type="button"
          onMouseDown={keepPanelFocusOnMouseDown}
          onClick={() => setCalcState((prev) => inputOperator(prev, '-'))}
          className={operatorKeyClass('-')}
          aria-label="Subtrair"
          title="Subtrair (-)"
        >
          −
        </button>

        {(['1', '2', '3'] as const).map((digit) => (
          <button
            key={digit}
            type="button"
            onMouseDown={keepPanelFocusOnMouseDown}
            onClick={() => setCalcState((prev) => inputDigit(prev, digit))}
            className={digitKeyClass}
          >
            {digit}
          </button>
        ))}
        <button
          type="button"
          onMouseDown={keepPanelFocusOnMouseDown}
          onClick={() => setCalcState((prev) => inputOperator(prev, '+'))}
          className={operatorKeyClass('+')}
          aria-label="Somar"
          title="Somar (+)"
        >
          +
        </button>

        <button
          type="button"
          onMouseDown={keepPanelFocusOnMouseDown}
          onClick={() => setCalcState((prev) => backspace(prev))}
          className={utilKeyClass}
          aria-label="Apagar último dígito"
          title="Apagar (Backspace)"
        >
          <Delete className="h-4 w-4" />
        </button>
        <button
          type="button"
          onMouseDown={keepPanelFocusOnMouseDown}
          onClick={() => setCalcState((prev) => inputDigit(prev, '0'))}
          className={digitKeyClass}
        >
          0
        </button>
        <button
          type="button"
          onMouseDown={keepPanelFocusOnMouseDown}
          onClick={() => setCalcState((prev) => inputDecimal(prev))}
          className={digitKeyClass}
          title="Separador decimal (,)"
        >
          ,
        </button>
        <button
          type="button"
          onMouseDown={keepPanelFocusOnMouseDown}
          onClick={() => setCalcState((prev) => evaluateEquals(prev))}
          className={cn(
            baseKeyClass,
            'bg-blue-600 text-base text-white hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600',
          )}
          aria-label="Calcular resultado"
          title="Calcular (= ou Enter)"
        >
          =
        </button>
      </div>

      {/* Rodapé: copiar resultado */}
      <div className="border-t border-[var(--border-hairline)] bg-[var(--surface-subcard)]/50 px-3.5 py-2.5">
        <button
          type="button"
          onMouseDown={keepPanelFocusOnMouseDown}
          onClick={() => void handleCopyValue()}
          disabled={Boolean(calcState.error)}
          className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:pointer-events-none disabled:opacity-50 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
        >
          {copiedFeedback ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Copiado!</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              <span>Copiar valor (R$)</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
