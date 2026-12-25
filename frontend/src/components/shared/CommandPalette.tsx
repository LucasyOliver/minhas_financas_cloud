import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDownCircle,
  ArrowLeftRight,
  ArrowUpCircle,
  BarChart3,
  Calculator,
  Calendar,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Eye,
  EyeOff,
  FileBarChart2,
  HandCoins,
  Keyboard,
  Landmark,
  LayoutDashboard,
  LayoutGrid,
  ListOrdered,
  ListTree,
  Moon,
  PiggyBank,
  Search,
  Settings,
  Shapes,
  SlidersHorizontal,
  StickyNote,
  Sun,
  Tag,
  Target,
  TrendingUp,
} from 'lucide-react';

import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenShortcuts: () => void;
}

type CommandGroupId = 'actions' | 'navigation' | 'period_theme';

interface CommandItem {
  id: string;
  group: CommandGroupId;
  label: string;
  subtitle?: string;
  keywords: string[];
  shortcut?: string[];
  icon: React.ComponentType<{ className?: string }>;
  iconClassName?: string;
  run: () => void;
}

const GROUP_LABELS: Record<CommandGroupId, string> = {
  actions: 'Ações Rápidas',
  navigation: 'Navegação',
  period_theme: 'Período & Tema',
};

const GROUP_ORDER: CommandGroupId[] = ['actions', 'navigation', 'period_theme'];

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function CommandPalette({
  open,
  onOpenChange,
  onOpenShortcuts,
}: CommandPaletteProps) {
  const navigate = useNavigate();
  const {
    theme,
    toggleTheme,
    privacyMode,
    togglePrivacyMode,
    toggleCalculator,
    goToPrevMonth,
    goToNextMonth,
    goToCurrentMonth,
    openTransactionDrawer,
    openCardExpenseDrawer,
  } = useAppState();

  const [query, setQuery] = React.useState('');
  const [activeIndex, setActiveIndex] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const listRef = React.useRef<HTMLDivElement | null>(null);

  const close = React.useCallback(() => {
    onOpenChange(false);
  }, [onOpenChange]);

  const commands = React.useMemo<CommandItem[]>(() => {
    const navigateToCreate = (path: string) => {
      close();
      navigate(`${path}?new=1`, { state: { openCreate: true } });
    };

    const navigateTo = (path: string) => {
      close();
      navigate(path);
    };

    return [
      // Ações Rápidas
      {
        id: 'action-new-expense',
        group: 'actions',
        label: 'Nova Despesa',
        subtitle: 'Registrar saída em conta bancária',
        keywords: ['despesa', 'gasto', 'saida', 'novo', 'lancamento', 'pagar'],
        shortcut: ['N'],
        icon: ArrowDownCircle,
        iconClassName: 'text-red-500 dark:text-red-400',
        run: () => {
          close();
          openTransactionDrawer('expense');
        },
      },
      {
        id: 'action-new-card-expense',
        group: 'actions',
        label: 'Nova Despesa no Cartão',
        subtitle: 'Compra à vista ou parcelada no crédito',
        keywords: [
          'cartao',
          'credito',
          'compra',
          'parcela',
          'fatura',
          'despesa',
        ],
        shortcut: ['Shift', 'C'],
        icon: CreditCard,
        iconClassName: 'text-violet-500 dark:text-violet-400',
        run: () => {
          close();
          openCardExpenseDrawer(null);
        },
      },
      {
        id: 'action-new-income',
        group: 'actions',
        label: 'Nova Receita',
        subtitle: 'Registrar entrada, salário ou ganho',
        keywords: ['receita', 'entrada', 'salario', 'ganho', 'receber'],
        shortcut: ['Shift', 'I'],
        icon: ArrowUpCircle,
        iconClassName: 'text-emerald-500 dark:text-emerald-400',
        run: () => {
          close();
          openTransactionDrawer('income');
        },
      },
      {
        id: 'action-new-transfer',
        group: 'actions',
        label: 'Nova Transferência',
        subtitle: 'Movimentar saldo entre contas',
        keywords: ['transferencia', 'mover', 'pix', 'poupar', 'resgate'],
        shortcut: ['Shift', 'T'],
        icon: ArrowLeftRight,
        iconClassName: 'text-blue-500 dark:text-blue-400',
        run: () => {
          close();
          openTransactionDrawer('transfer');
        },
      },
      {
        id: 'action-open-calculator',
        group: 'actions',
        label: 'Abrir Calculadora Rápida',
        subtitle: 'Abrir ou fechar calculadora flutuante arrastável',
        keywords: [
          'calculadora',
          'calcular',
          'conta',
          'soma',
          'porcentagem',
          'cambio',
          'calculator',
        ],
        shortcut: ['Shift', 'K'],
        icon: Calculator,
        iconClassName: 'text-blue-600 dark:text-blue-400',
        run: () => {
          close();
          toggleCalculator();
        },
      },
      {
        id: 'action-balance-breakdown',
        group: 'actions',
        label: 'Detalhamento do saldo',
        subtitle: 'Ver composição completa do saldo atual e previsto',
        keywords: [
          'detalhamento',
          'detalhar',
          'saldo',
          'composicao',
          'breakdown',
          'atual',
          'previsto',
          'extrato',
        ],
        icon: ListTree,
        iconClassName: 'text-blue-500 dark:text-blue-400',
        run: () => navigateTo('/?breakdown=1'),
      },
      {
        id: 'action-balance-config',
        group: 'actions',
        label: 'Configurar saldo e gráfico',
        subtitle: 'Ajustar saldo inicial, orçamentos e sparkline do Hero',
        keywords: [
          'configurar',
          'saldo',
          'grafico',
          'sparkline',
          'hero',
          'preferencias',
          'orcamentos',
          'privacidade',
        ],
        icon: SlidersHorizontal,
        iconClassName: 'text-amber-500 dark:text-amber-400',
        run: () => navigateTo('/?balanceConfig=1'),
      },
      {
        id: 'action-dashboard-customize',
        group: 'actions',
        label: 'Configurar resumo do Dashboard',
        subtitle: 'Mostrar, ocultar, reordenar e ajustar largura dos blocos',
        keywords: [
          'configurar',
          'resumo',
          'dashboard',
          'widgets',
          'blocos',
          'layout',
          'personalizar',
          'ordem',
          'kpis',
        ],
        icon: LayoutGrid,
        iconClassName: 'text-blue-500 dark:text-blue-400',
        run: () => navigateTo('/?customize=1'),
      },
      {
        id: 'action-new-account',
        group: 'actions',
        label: 'Nova Conta',
        subtitle: 'Cadastrar conta bancária ou carteira',
        keywords: ['conta', 'banco', 'carteira', 'criar', 'cadastrar'],
        icon: Landmark,
        iconClassName: 'text-blue-500 dark:text-blue-400',
        run: () => navigateToCreate('/accounts'),
      },
      {
        id: 'action-new-card',
        group: 'actions',
        label: 'Novo Cartão',
        subtitle: 'Cadastrar cartão de crédito e limite',
        keywords: ['cartao', 'credito', 'limite', 'fatura', 'criar'],
        icon: CreditCard,
        iconClassName: 'text-violet-500 dark:text-violet-400',
        run: () => navigateToCreate('/cards'),
      },
      {
        id: 'action-new-budget',
        group: 'actions',
        label: 'Novo Orçamento',
        subtitle: 'Definir limite mensal de despesas ou receitas',
        keywords: ['orcamento', 'meta', 'limite', 'planejamento', 'criar'],
        icon: PiggyBank,
        iconClassName: 'text-amber-500 dark:text-amber-400',
        run: () => navigateToCreate('/budgets'),
      },
      {
        id: 'action-new-goal',
        group: 'actions',
        label: 'Novo objetivo',
        subtitle: 'Criar objetivo, reserva ou meta financeira',
        keywords: [
          'objetivo',
          'meta',
          'sonho',
          'reserva',
          'poupar',
          'planejamento',
          'criar',
          'novo',
        ],
        icon: Target,
        iconClassName: 'text-amber-600 dark:text-amber-400',
        run: () => navigateToCreate('/goals'),
      },
      {
        id: 'action-new-category',
        group: 'actions',
        label: 'Nova Categoria',
        subtitle: 'Criar categoria ou subcategoria',
        keywords: ['categoria', 'subcategoria', 'classificacao', 'criar'],
        icon: Shapes,
        iconClassName: 'text-emerald-500 dark:text-emerald-400',
        run: () => navigateToCreate('/categories'),
      },
      {
        id: 'action-new-tag',
        group: 'actions',
        label: 'Nova Tag',
        subtitle: 'Criar marcador personalizado',
        keywords: ['tag', 'etiqueta', 'marcador', 'criar'],
        icon: Tag,
        iconClassName: 'text-pink-500 dark:text-pink-400',
        run: () => navigateToCreate('/tags'),
      },
      {
        id: 'action-new-loan',
        group: 'actions',
        label: 'Novo empréstimo',
        subtitle: 'Registrar empréstimo a receber ou a pagar',
        keywords: [
          'emprestimo',
          'divida',
          'emprestei',
          'receber',
          'pagar',
          'parcelas',
          'loan',
          'novo',
          'criar',
        ],
        icon: HandCoins,
        iconClassName: 'text-cyan-600 dark:text-cyan-400',
        run: () => navigateToCreate('/loans'),
      },
      {
        id: 'action-new-note',
        group: 'actions',
        label: 'Nova nota',
        subtitle: 'Criar nota avulsa ou lembrete financeiro',
        keywords: [
          'nota',
          'notas',
          'anotacao',
          'lembrete',
          'bloco',
          'notes',
          'nova',
          'criar',
        ],
        icon: StickyNote,
        iconClassName: 'text-emerald-600 dark:text-emerald-400',
        run: () => navigateToCreate('/notes'),
      },

      // Navegação
      {
        id: 'nav-dashboard',
        group: 'navigation',
        label: 'Dashboard',
        subtitle: 'Visão geral de saldos, KPIs e orçamentos',
        keywords: ['inicio', 'home', 'painel', 'resumo', 'dashboard'],
        shortcut: ['G', 'D'],
        icon: LayoutDashboard,
        run: () => navigateTo('/'),
      },
      {
        id: 'nav-accounts',
        group: 'navigation',
        label: 'Contas',
        subtitle: 'Saldos atuais, previstos e transferências',
        keywords: ['contas', 'bancos', 'carteiras', 'saldo'],
        shortcut: ['G', 'A'],
        icon: Landmark,
        run: () => navigateTo('/accounts'),
      },
      {
        id: 'nav-transactions',
        group: 'navigation',
        label: 'Lançamentos',
        subtitle: 'Extrato completo de receitas e despesas',
        keywords: ['lancamentos', 'extrato', 'transacoes', 'movimentacoes'],
        shortcut: ['G', 'L'],
        icon: ListOrdered,
        run: () => navigateTo('/transactions'),
      },
      {
        id: 'nav-cards',
        group: 'navigation',
        label: 'Cartões',
        subtitle: 'Limites, faturas abertas e pagamentos',
        keywords: ['cartoes', 'faturas', 'credito'],
        shortcut: ['G', 'C'],
        icon: CreditCard,
        run: () => navigateTo('/cards'),
      },
      {
        id: 'nav-budgets',
        group: 'navigation',
        label: 'Orçamentos',
        subtitle: 'Acompanhamento de limites por categoria',
        keywords: ['orcamentos', 'budgets', 'planejamento'],
        shortcut: ['G', 'B'],
        icon: PiggyBank,
        run: () => navigateTo('/budgets'),
      },
      {
        id: 'nav-goals',
        group: 'navigation',
        label: 'Ir para Objetivos',
        subtitle: 'Acompanhar progresso de metas, sonhos e reservas',
        keywords: ['objetivos', 'metas', 'goals', 'sonhos', 'reserva'],
        icon: Target,
        iconClassName: 'text-amber-600 dark:text-amber-400',
        run: () => navigateTo('/goals'),
      },
      {
        id: 'nav-analytics',
        group: 'navigation',
        label: 'Gráficos',
        subtitle: 'Rankings, evolução diária/mensal e recorrências',
        keywords: ['graficos', 'analytics', 'charts', 'evolucao'],
        icon: BarChart3,
        run: () => navigateTo('/analytics'),
      },
      {
        id: 'nav-balance-projection',
        group: 'navigation',
        label: 'Projeção de saldo (12 meses)',
        subtitle: 'Evolução futura de receitas, despesas e saldo previsto',
        keywords: [
          'projecao',
          'saldo',
          '12 meses',
          'futuro',
          'previsao',
          'fluxo',
          'caixa',
          'graficos',
          'analytics',
          'projection',
        ],
        icon: TrendingUp,
        iconClassName: 'text-indigo-500 dark:text-indigo-400',
        run: () => navigateTo('/analytics?tab=projection'),
      },
      {
        id: 'nav-market',
        group: 'navigation',
        label: 'Ir para Indicadores Econômicos',
        subtitle: 'Selic, CDI, IPCA, IGP-M, PTAX e cotações de mercado',
        keywords: [
          'indicadores',
          'economicos',
          'mercado',
          'market',
          'selic',
          'cdi',
          'ipca',
          'igpm',
          'dolar',
          'euro',
          'ptax',
          'bitcoin',
          'ibovespa',
          'cotacoes',
          'bcb',
          'juros',
          'inflacao',
          'cambio',
        ],
        icon: Landmark,
        iconClassName: 'text-blue-600 dark:text-blue-400',
        run: () => navigateTo('/market'),
      },
      {
        id: 'nav-reports',
        group: 'navigation',
        label: 'Relatórios',
        subtitle: 'Filtros avançados e filtros salvos',
        keywords: ['relatorios', 'reports', 'filtros', 'analise'],
        shortcut: ['G', 'R'],
        icon: FileBarChart2,
        run: () => navigateTo('/reports'),
      },
      {
        id: 'nav-categories',
        group: 'navigation',
        label: 'Categorias',
        subtitle: 'Gerenciar categorias e subcategorias',
        keywords: ['categorias', 'subcategorias'],
        icon: Shapes,
        run: () => navigateTo('/categories'),
      },
      {
        id: 'nav-tags',
        group: 'navigation',
        label: 'Tags',
        subtitle: 'Gerenciar tags de lançamentos',
        keywords: ['tags', 'marcadores', 'etiquetas'],
        icon: Tag,
        run: () => navigateTo('/tags'),
      },
      {
        id: 'nav-loans',
        group: 'navigation',
        label: 'Ir para Empréstimos',
        subtitle: 'Controlar valores a receber, a pagar e histórico de quitação',
        keywords: [
          'emprestimos',
          'emprestimo',
          'loans',
          'emprestei',
          'dividas',
          'receber',
          'pagar',
        ],
        icon: HandCoins,
        iconClassName: 'text-cyan-600 dark:text-cyan-400',
        run: () => navigateTo('/loans'),
      },
      {
        id: 'nav-notes',
        group: 'navigation',
        label: 'Ir para Notas',
        subtitle: 'Anotações avulsas, fixadas e lembretes com datas',
        keywords: [
          'notas',
          'nota',
          'notes',
          'anotacoes',
          'lembretes',
          'bloco',
        ],
        icon: StickyNote,
        iconClassName: 'text-emerald-600 dark:text-emerald-400',
        run: () => navigateTo('/notes'),
      },
      {
        id: 'nav-settings',
        group: 'navigation',
        label: 'Configurações',
        subtitle: 'Perfis, preferências e informações do app',
        keywords: ['configuracoes', 'settings', 'perfis', 'preferencias'],
        icon: Settings,
        run: () => navigateTo('/settings'),
      },

      // Período & Tema
      {
        id: 'period-prev-month',
        group: 'period_theme',
        label: 'Mês anterior',
        subtitle: 'Retroceder um mês no período ativo',
        keywords: ['mes', 'anterior', 'voltar', 'periodo', 'data'],
        shortcut: ['['],
        icon: ChevronLeft,
        run: () => {
          goToPrevMonth();
          close();
        },
      },
      {
        id: 'period-next-month',
        group: 'period_theme',
        label: 'Próximo mês',
        subtitle: 'Avançar um mês no período ativo',
        keywords: ['mes', 'proximo', 'avancar', 'periodo', 'data'],
        shortcut: [']'],
        icon: ChevronRight,
        run: () => {
          goToNextMonth();
          close();
        },
      },
      {
        id: 'period-today',
        group: 'period_theme',
        label: 'Voltar para hoje',
        subtitle: 'Selecionar o mês atual',
        keywords: ['hoje', 'atual', 'mes', 'corrente', 'periodo'],
        shortcut: ['T'],
        icon: Calendar,
        run: () => {
          goToCurrentMonth();
          close();
        },
      },
      {
        id: 'theme-toggle',
        group: 'period_theme',
        label: 'Alternar tema Claro/Escuro',
        subtitle:
          theme === 'dark'
            ? 'Mudar para o modo claro'
            : 'Mudar para o modo escuro',
        keywords: ['tema', 'claro', 'escuro', 'dark', 'light', 'aparencia'],
        icon: theme === 'dark' ? Sun : Moon,
        run: () => {
          toggleTheme();
          close();
        },
      },
      {
        id: 'privacy-mode-toggle',
        group: 'period_theme',
        label: 'Alternar Modo Privado',
        subtitle: privacyMode
          ? 'Desativar — mostrar valores monetários'
          : 'Ativar — ocultar valores monetários',
        keywords: [
          'privado',
          'privacidade',
          'ocultar',
          'esconder',
          'mascarar',
          'valores',
          'olho',
          'privacy',
          'sigilo',
        ],
        shortcut: ['Shift', 'P'],
        icon: privacyMode ? Eye : EyeOff,
        iconClassName: privacyMode
          ? 'text-amber-600 dark:text-amber-400'
          : undefined,
        run: () => {
          togglePrivacyMode();
          close();
        },
      },
      {
        id: 'open-shortcuts',
        group: 'period_theme',
        label: 'Ver todos os atalhos',
        subtitle: 'Abrir tabela completa de atalhos de teclado',
        keywords: ['atalhos', 'teclado', 'ajuda', 'shortcuts', 'comandos'],
        shortcut: ['?'],
        icon: Keyboard,
        run: () => {
          close();
          onOpenShortcuts();
        },
      },
    ];
  }, [
    close,
    goToCurrentMonth,
    goToNextMonth,
    goToPrevMonth,
    navigate,
    onOpenShortcuts,
    openCardExpenseDrawer,
    openTransactionDrawer,
    privacyMode,
    theme,
    toggleCalculator,
    togglePrivacyMode,
    toggleTheme,
  ]);

  const filteredCommands = React.useMemo(() => {
    const normalizedQuery = normalizeText(query);
    if (!normalizedQuery) {
      return commands;
    }
    const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
    return commands.filter((cmd) => {
      const haystack = normalizeText(
        [
          cmd.label,
          cmd.subtitle ?? '',
          GROUP_LABELS[cmd.group],
          ...cmd.keywords,
        ].join(' '),
      );
      return tokens.every((token) => haystack.includes(token));
    });
  }, [commands, query]);

  const groupedCommands = React.useMemo(() => {
    let flatIdx = 0;
    const groups: Array<{
      id: CommandGroupId;
      label: string;
      items: Array<{ command: CommandItem; flatIndex: number }>;
    }> = [];

    for (const groupId of GROUP_ORDER) {
      const items = filteredCommands
        .filter((cmd) => cmd.group === groupId)
        .map((command) => ({ command, flatIndex: flatIdx++ }));
      if (items.length > 0) {
        groups.push({
          id: groupId,
          label: GROUP_LABELS[groupId],
          items,
        });
      }
    }

    return { groups, flatList: groups.flatMap((g) => g.items.map((i) => i.command)) };
  }, [filteredCommands]);

  React.useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      const frame = window.requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(frame);
    }
    return undefined;
  }, [open]);

  React.useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  React.useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-command-index="${activeIndex}"]`,
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const total = groupedCommands.flatList.length;

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }

    if (total === 0) {
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % total);
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + total) % total);
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      const selected = groupedCommands.flatList[activeIndex];
      selected?.run();
    }
  };

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/50 px-4 pt-[12vh] backdrop-blur-[1px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          close();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Paleta de comandos"
        onKeyDown={handleKeyDown}
        className="flex w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        {/* Search Input */}
        <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3.5 dark:border-slate-800">
          <Search className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Digite um comando, página ou ação..."
            aria-label="Buscar comando"
            className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500"
          />
          <kbd className="hidden shrink-0 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-500 sm:inline-flex dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
            Esc
          </kbd>
        </div>

        {/* Command List */}
        <div
          ref={listRef}
          role="listbox"
          aria-label="Comandos disponíveis"
          className="max-h-[58vh] overflow-y-auto p-2"
        >
          {groupedCommands.groups.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-1 py-10 text-center">
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                Nenhum comando encontrado
              </p>
              <p className="text-xs text-slate-400 dark:text-slate-500">
                Tente buscar por &ldquo;despesa&rdquo;, &ldquo;cartões&rdquo;,
                &ldquo;tema&rdquo; ou &ldquo;relatórios&rdquo;.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {groupedCommands.groups.map((group) => (
                <div key={group.id}>
                  <div className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    {group.label}
                  </div>
                  <div className="space-y-0.5">
                    {group.items.map(({ command, flatIndex }) => {
                      const Icon = command.icon;
                      const isActive = flatIndex === activeIndex;
                      return (
                        <button
                          key={command.id}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          data-command-index={flatIndex}
                          onMouseEnter={() => setActiveIndex(flatIndex)}
                          onClick={() => command.run()}
                          className={cn(
                            'flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer',
                            isActive
                              ? 'bg-blue-50 text-blue-950 dark:bg-blue-950/60 dark:text-blue-50'
                              : 'text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/70',
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              className={cn(
                                'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors',
                                isActive
                                  ? 'border-blue-200 bg-white dark:border-blue-800 dark:bg-slate-900'
                                  : 'border-slate-200/70 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/80',
                              )}
                            >
                              <Icon
                                className={cn(
                                  'h-4 w-4',
                                  command.iconClassName ??
                                    (isActive
                                      ? 'text-blue-600 dark:text-blue-400'
                                      : 'text-slate-500 dark:text-slate-400'),
                                )}
                              />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium">
                                {command.label}
                              </p>
                              {command.subtitle && (
                                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                                  {command.subtitle}
                                </p>
                              )}
                            </div>
                          </div>

                          {command.shortcut && command.shortcut.length > 0 && (
                            <span className="flex shrink-0 items-center gap-1">
                              {command.shortcut.map((keyLabel) => (
                                <kbd
                                  key={keyLabel}
                                  className="inline-flex min-w-[22px] items-center justify-center rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 shadow-2xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                >
                                  {keyLabel}
                                </kbd>
                              ))}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer hints */}
        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/80 px-4 py-2 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-800">
                ↑
              </kbd>
              <kbd className="rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-800">
                ↓
              </kbd>
              <span>navegar</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-800">
                Enter
              </kbd>
              <span>executar</span>
            </span>
          </div>
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-800">
              Ctrl+K
            </kbd>
            <span>paleta</span>
          </span>
        </div>
      </div>
    </div>
  );
}
