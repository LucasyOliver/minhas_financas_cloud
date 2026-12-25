import * as React from 'react';
import { Keyboard } from 'lucide-react';

import { Dialog } from '@/components/ui/dialog';

interface ShortcutsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface ShortcutRow {
  label: string;
  combos: string[][];
}

interface ShortcutGroup {
  title: string;
  items: ShortcutRow[];
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Lançamentos rápidos',
    items: [
      { label: 'Abrir ação rápida / novo lançamento', combos: [['N']] },
      { label: 'Nova receita', combos: [['Shift', 'I']] },
      { label: 'Nova transferência', combos: [['Shift', 'T']] },
      { label: 'Nova despesa no cartão', combos: [['Shift', 'C']] },
      { label: 'Salvar formulário aberto', combos: [['Ctrl', 'Enter']] },
    ],
  },
  {
    title: 'Navegação entre módulos',
    items: [
      { label: 'Ir para Dashboard', combos: [['G', 'D']] },
      { label: 'Ir para Contas', combos: [['G', 'A']] },
      { label: 'Ir para Lançamentos', combos: [['G', 'L']] },
      { label: 'Ir para Cartões de Crédito', combos: [['G', 'C']] },
      { label: 'Ir para Orçamentos', combos: [['G', 'B']] },
      { label: 'Ir para Relatórios Avançados', combos: [['G', 'R']] },
    ],
  },
  {
    title: 'Navegação de período',
    items: [
      {
        label: 'Mês anterior',
        combos: [['['], ['Alt', '←']],
      },
      {
        label: 'Próximo mês',
        combos: [[']'], ['Alt', '→']],
      },
      { label: 'Voltar para o mês atual (Hoje)', combos: [['T']] },
    ],
  },
  {
    title: 'Busca e utilitários',
    items: [
      {
        label: 'Abrir paleta de comandos',
        combos: [
          ['Ctrl', 'K'],
          ['⌘', 'K'],
        ],
      },
      {
        label: 'Focar busca rápida (ou abrir paleta)',
        combos: [['/']],
      },
      {
        label: 'Alternar Modo Privado (ocultar valores)',
        combos: [['Shift', 'P']],
      },
      {
        label: 'Abrir/fechar Calculadora rápida',
        combos: [['Shift', 'K']],
      },
      { label: 'Exibir atalhos de teclado', combos: [['?']] },
      {
        label: 'Fechar modal, drawer ou limpar busca',
        combos: [['Esc']],
      },
    ],
  },
];

function KbdBadge({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex min-w-[24px] items-center justify-center rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700 shadow-2xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
      {children}
    </kbd>
  );
}

export function ShortcutsModal({ open, onOpenChange }: ShortcutsModalProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Atalhos de teclado"
      description="Navegue, registre lançamentos e alterne períodos rapidamente sem tirar as mãos do teclado."
      className="max-w-2xl"
    >
      <div className="space-y-5">
        <div className="grid max-h-[65vh] grid-cols-1 gap-4 overflow-y-auto pr-1 sm:grid-cols-2">
          {SHORTCUT_GROUPS.map((group) => (
            <section
              key={group.title}
              className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-900/60"
            >
              <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {group.title}
              </h3>
              <ul className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
                {group.items.map((item) => (
                  <li
                    key={item.label}
                    className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0"
                  >
                    <span className="text-xs text-slate-700 dark:text-slate-300">
                      {item.label}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {item.combos.map((combo, comboIdx) => (
                        <React.Fragment key={combo.join('+')}>
                          {comboIdx > 0 && (
                            <span className="text-[10px] text-slate-400 dark:text-slate-500">
                              ou
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1">
                            {combo.map((keyLabel) => (
                              <KbdBadge key={keyLabel}>{keyLabel}</KbdBadge>
                            ))}
                          </span>
                        </React.Fragment>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/70 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
            <span>
              Atalhos de tecla única são pausados automaticamente enquanto você
              digita em campos de texto.
            </span>
          </div>
          <span className="hidden shrink-0 items-center gap-1 sm:inline-flex">
            <KbdBadge>Esc</KbdBadge>
            <span>fechar</span>
          </span>
        </div>
      </div>
    </Dialog>
  );
}
