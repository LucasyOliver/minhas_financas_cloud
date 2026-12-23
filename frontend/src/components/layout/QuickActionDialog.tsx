import { useNavigate } from 'react-router-dom';
import {
  ArrowDownCircle,
  ArrowLeftRight,
  ArrowUpCircle,
  ChevronRight,
  CreditCard,
  Keyboard,
  Landmark,
  Shapes,
  Tag,
} from 'lucide-react';

import { Dialog } from '@/components/ui/dialog';
import { useAppState } from '@/stores/appStore';

interface QuickShortcutHint {
  keys: string[];
  label: string;
}

const KEYBOARD_HINTS: QuickShortcutHint[] = [
  { keys: ['N'], label: 'Ação rápida' },
  { keys: ['Shift', 'I'], label: 'Nova receita' },
  { keys: ['Shift', 'T'], label: 'Nova transferência' },
  { keys: ['Shift', 'C'], label: 'Despesa no cartão' },
  { keys: ['['], label: 'Mês anterior' },
  { keys: [']'], label: 'Próximo mês' },
  { keys: ['G', 'L'], label: 'Lançamentos' },
  { keys: ['G', 'C'], label: 'Cartões' },
];

export function QuickActionDialog() {
  const navigate = useNavigate();
  const {
    quickCreateOpen,
    setQuickCreateOpen,
    openTransactionDrawer,
    openCardExpenseDrawer,
  } = useAppState();

  const handleNavigateAction = (path: string) => {
    setQuickCreateOpen(false);
    navigate(path, { state: { openCreate: true } });
  };

  return (
    <Dialog
      open={quickCreateOpen}
      onOpenChange={setQuickCreateOpen}
      title="Ação rápida"
      description="Registre movimentações financeiras ou cadastre novos itens rapidamente."
      className="max-w-xl"
    >
      <div className="space-y-5">
        {/* Lançamentos rápidos */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <button
            type="button"
            onClick={() => openTransactionDrawer('expense')}
            className="group flex flex-col items-start gap-2 rounded-xl border border-slate-200 bg-white p-3 text-left transition-all hover:border-red-300 hover:bg-red-50/40 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-red-800 dark:hover:bg-red-950/30 cursor-pointer"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-100 text-red-600 dark:bg-red-950 dark:text-red-400">
              <ArrowDownCircle className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Despesa
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Conta bancária
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => openCardExpenseDrawer(null)}
            className="group flex flex-col items-start gap-2 rounded-xl border border-slate-200 bg-white p-3 text-left transition-all hover:border-violet-300 hover:bg-violet-50/40 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-violet-800 dark:hover:bg-violet-950/30 cursor-pointer"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-100 text-violet-600 dark:bg-violet-950 dark:text-violet-400">
              <CreditCard className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Cartão
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Compra ou parcela
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => openTransactionDrawer('income')}
            className="group flex flex-col items-start gap-2 rounded-xl border border-slate-200 bg-white p-3 text-left transition-all hover:border-emerald-300 hover:bg-emerald-50/40 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-emerald-800 dark:hover:bg-emerald-950/30 cursor-pointer"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-400">
              <ArrowUpCircle className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Receita
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Entradas e ganhos
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => openTransactionDrawer('transfer')}
            className="group flex flex-col items-start gap-2 rounded-xl border border-slate-200 bg-white p-3 text-left transition-all hover:border-blue-300 hover:bg-blue-50/40 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-800 dark:hover:bg-blue-950/30 cursor-pointer"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-100 text-blue-600 dark:bg-blue-950 dark:text-blue-400">
              <ArrowLeftRight className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Transferência
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Entre contas
              </p>
            </div>
          </button>
        </div>

        {/* Cadastros rápidos */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => handleNavigateAction('/accounts?new=1')}
            className="group flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-left transition-all hover:border-blue-300 hover:bg-blue-50/40 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-800 dark:hover:bg-blue-950/30 cursor-pointer"
          >
            <Landmark className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
            <span className="flex-1 text-xs font-semibold text-slate-800 dark:text-slate-200">
              Nova Conta
            </span>
            <ChevronRight className="h-3.5 w-3.5 text-slate-400 group-hover:text-blue-600" />
          </button>

          <button
            type="button"
            onClick={() => handleNavigateAction('/categories?new=1')}
            className="group flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-left transition-all hover:border-emerald-300 hover:bg-emerald-50/40 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-emerald-800 dark:hover:bg-emerald-950/30 cursor-pointer"
          >
            <Shapes className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span className="flex-1 text-xs font-semibold text-slate-800 dark:text-slate-200">
              Nova Categoria
            </span>
            <ChevronRight className="h-3.5 w-3.5 text-slate-400 group-hover:text-emerald-600" />
          </button>

          <button
            type="button"
            onClick={() => handleNavigateAction('/tags?new=1')}
            className="group flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-left transition-all hover:border-violet-300 hover:bg-violet-50/40 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-violet-800 dark:hover:bg-violet-950/30 cursor-pointer"
          >
            <Tag className="h-4 w-4 shrink-0 text-violet-600 dark:text-violet-400" />
            <span className="flex-1 text-xs font-semibold text-slate-800 dark:text-slate-200">
              Nova Tag
            </span>
            <ChevronRight className="h-3.5 w-3.5 text-slate-400 group-hover:text-violet-600" />
          </button>
        </div>

        {/* Keyboard Shortcuts Reference */}
        <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
            <Keyboard className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            <span>Atalhos de teclado</span>
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-2">
            {KEYBOARD_HINTS.map((hint) => (
              <div
                key={hint.label}
                className="flex items-center justify-between gap-2 text-xs"
              >
                <span className="text-slate-500 dark:text-slate-400">
                  {hint.label}
                </span>
                <span className="flex items-center gap-1">
                  {hint.keys.map((keyLabel) => (
                    <kbd
                      key={keyLabel}
                      className="inline-flex min-w-[22px] items-center justify-center rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-700 shadow-2xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      {keyLabel}
                    </kbd>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
