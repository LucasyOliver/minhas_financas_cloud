import * as React from 'react';
import { NavLink } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  Calendar,
  CreditCard,
  FileBarChart2,
  Landmark,
  LayoutGrid,
  Moon,
  Percent,
  PieChart,
  RefreshCw,
  Settings,
  Shapes,
  Sparkles,
  Sun,
  Tag,
  Target,
  TrendingUp,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';

interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  end?: boolean;
}

interface Phase2Item {
  label: string;
  icon: LucideIcon;
}

const MVP_NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', to: '/', icon: LayoutGrid, end: true },
  { label: 'Contas', to: '/accounts', icon: Landmark },
  { label: 'Lançamentos', to: '/transactions', icon: ArrowLeftRight },
  { label: 'Cartões', to: '/cards', icon: CreditCard },
  { label: 'Orçamentos', to: '/budgets', icon: Percent },
  { label: 'Relatórios', to: '/reports', icon: FileBarChart2 },
  { label: 'Gráficos', to: '/analytics', icon: PieChart },
  { label: 'Categorias', to: '/categories', icon: Shapes },
  { label: 'Tags', to: '/tags', icon: Tag },
];

const PHASE2_NAV_ITEMS: Phase2Item[] = [
  { label: 'Metas', icon: Target },
  { label: 'Calendário', icon: Calendar },
  { label: 'Assistente IA', icon: Sparkles },
  { label: 'Investimentos', icon: TrendingUp },
  { label: 'Ferramentas', icon: Wrench },
];

export function Sidebar() {
  const queryClient = useQueryClient();
  const { sidebarCollapsed, theme, toggleTheme } = useAppState();
  const [isRefreshing, setIsRefreshing] = React.useState(false);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await queryClient.invalidateQueries();
    } finally {
      window.setTimeout(() => setIsRefreshing(false), 450);
    }
  };

  return (
    <aside
      aria-label="Navegação principal"
      className={cn(
        'flex shrink-0 flex-col border-r border-slate-200/80 bg-white transition-[width] duration-200 ease-in-out dark:border-slate-800 dark:bg-slate-900',
        sidebarCollapsed ? 'w-16' : 'w-60',
      )}
    >
      {/* Scrollable Navigation Sections */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3">
        {/* MVP Group */}
        <ul className="space-y-1">
          {MVP_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  title={sidebarCollapsed ? item.label : undefined}
                  className={({ isActive }) =>
                    cn(
                      'group flex h-10 items-center rounded-xl text-sm font-medium transition-colors',
                      sidebarCollapsed
                        ? 'justify-center px-0'
                        : 'gap-3 px-3',
                      isActive
                        ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400'
                        : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/80 dark:hover:text-slate-100',
                    )
                  }
                >
                  <Icon className="h-[19px] w-[19px] shrink-0" strokeWidth={1.9} />
                  {!sidebarCollapsed && (
                    <span className="truncate">{item.label}</span>
                  )}
                </NavLink>
              </li>
            );
          })}
        </ul>

        {/* Divider */}
        <div className="my-3 border-t border-slate-100 dark:border-slate-800" />

        {/* Phase 2 Disabled Group */}
        <ul className="space-y-1">
          {PHASE2_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.label}>
                <div
                  aria-disabled="true"
                  title={
                    sidebarCollapsed
                      ? `${item.label} — Em breve`
                      : 'Disponível na Fase 2'
                  }
                  className={cn(
                    'flex h-9 select-none items-center rounded-xl text-sm text-slate-400 opacity-75 dark:text-slate-500 cursor-not-allowed',
                    sidebarCollapsed
                      ? 'justify-center px-0'
                      : 'justify-between gap-2 px-3',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} />
                    {!sidebarCollapsed && (
                      <span className="truncate">{item.label}</span>
                    )}
                  </span>
                  {!sidebarCollapsed && (
                    <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                      Em breve
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Footer Actions */}
      <div className="border-t border-slate-100 px-2.5 py-2.5 dark:border-slate-800">
        <div className="space-y-1">
          <NavLink
            to="/settings"
            title={sidebarCollapsed ? 'Configurações' : undefined}
            className={({ isActive }) =>
              cn(
                'flex h-9 items-center rounded-xl text-sm font-medium transition-colors',
                sidebarCollapsed ? 'justify-center px-0' : 'gap-3 px-3',
                isActive
                  ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400'
                  : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/80 dark:hover:text-slate-100',
              )
            }
          >
            <Settings className="h-[18px] w-[18px] shrink-0" strokeWidth={1.9} />
            {!sidebarCollapsed && <span className="truncate">Configurações</span>}
          </NavLink>

          <button
            type="button"
            onClick={handleRefresh}
            title={sidebarCollapsed ? 'Recarregar dados' : undefined}
            aria-label="Recarregar dados"
            className={cn(
              'flex h-9 w-full items-center rounded-xl text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/80 dark:hover:text-slate-100 cursor-pointer',
              sidebarCollapsed ? 'justify-center px-0' : 'gap-3 px-3',
            )}
          >
            <RefreshCw
              className={cn(
                'h-[18px] w-[18px] shrink-0',
                isRefreshing && 'animate-spin text-blue-600 dark:text-blue-400',
              )}
              strokeWidth={1.9}
            />
            {!sidebarCollapsed && <span className="truncate">Recarregar</span>}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            title={
              sidebarCollapsed
                ? theme === 'dark'
                  ? 'Mudar para tema claro'
                  : 'Mudar para tema escuro'
                : undefined
            }
            aria-label={
              theme === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'
            }
            className={cn(
              'flex h-9 w-full items-center rounded-xl text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/80 dark:hover:text-slate-100 cursor-pointer',
              sidebarCollapsed ? 'justify-center px-0' : 'gap-3 px-3',
            )}
          >
            {theme === 'dark' ? (
              <Sun className="h-[18px] w-[18px] shrink-0 text-amber-400" strokeWidth={1.9} />
            ) : (
              <Moon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.9} />
            )}
            {!sidebarCollapsed && (
              <span className="truncate">
                {theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
              </span>
            )}
          </button>
        </div>
      </div>
    </aside>
  );
}
