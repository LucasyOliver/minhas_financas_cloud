import * as React from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  Calendar,
  Cloud,
  CreditCard,
  FileBarChart2,
  HandCoins,
  Landmark,
  LayoutGrid,
  LogOut,
  Moon,
  Percent,
  PieChart,
  RefreshCw,
  Settings,
  Shapes,
  Sparkles,
  StickyNote,
  Sun,
  Tag,
  Target,
  TrendingUp,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';

import { useAuthMe, useLogout } from '@/hooks/useAuth';
import { useSyncStatus } from '@/hooks/useBackups';
import { type DomainKey, getDomainTheme } from '@/lib/domainTheme';
import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';

interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  domain: DomainKey;
  end?: boolean;
}

interface Phase2Item {
  label: string;
  icon: LucideIcon;
}

const MVP_NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', to: '/', icon: LayoutGrid, domain: 'dashboard', end: true },
  { label: 'Contas', to: '/accounts', icon: Landmark, domain: 'accounts' },
  { label: 'Lançamentos', to: '/transactions', icon: ArrowLeftRight, domain: 'transactions' },
  { label: 'Cartões', to: '/cards', icon: CreditCard, domain: 'cards' },
  { label: 'Orçamentos', to: '/budgets', icon: Percent, domain: 'budgets' },
  { label: 'Objetivos', to: '/goals', icon: Target, domain: 'goals' },
  { label: 'Relatórios', to: '/reports', icon: FileBarChart2, domain: 'reports' },
  { label: 'Gráficos', to: '/analytics', icon: PieChart, domain: 'analytics' },
  { label: 'Indicadores', to: '/market', icon: Landmark, domain: 'market' },
  { label: 'Categorias', to: '/categories', icon: Shapes, domain: 'categories' },
  { label: 'Tags', to: '/tags', icon: Tag, domain: 'tags' },
  { label: 'Empréstimos', to: '/loans', icon: HandCoins, domain: 'loans' },
  { label: 'Notas', to: '/notes', icon: StickyNote, domain: 'notes' },
];

const PHASE2_NAV_ITEMS: Phase2Item[] = [
  { label: 'Calendário', icon: Calendar },
  { label: 'Assistente IA', icon: Sparkles },
  { label: 'Investimentos', icon: TrendingUp },
  { label: 'Ferramentas', icon: Wrench },
];

export interface SidebarProps {
  mobileOpen?: boolean;
  onMobileClose?: () => void;
}

export function Sidebar({
  mobileOpen = false,
  onMobileClose,
}: SidebarProps = {}) {
  const location = useLocation();
  const queryClient = useQueryClient();
  const { sidebarCollapsed, theme, toggleTheme } = useAppState();
  const { data: syncStatus } = useSyncStatus();
  const { data: authMe } = useAuthMe();
  const logoutMutation = useLogout();
  const [isRefreshing, setIsRefreshing] = React.useState(false);

  const isAuthenticated = Boolean(authMe?.authenticated);
  const authUsername = authMe?.user?.username ?? '';

  const hasRemoteUpdate = syncStatus?.state === 'remote_newer';
  const isCloudSyncRoute =
    location.pathname === '/settings' && location.hash === '#cloud-sync';

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await queryClient.invalidateQueries();
    } finally {
      window.setTimeout(() => setIsRefreshing(false), 450);
    }
  };

  const renderNavigationContent = (collapsed: boolean, isMobile: boolean) => {
    const handleNavClick = () => {
      if (isMobile) {
        onMobileClose?.();
      }
    };

    return (
      <>
        {/* Scrollable Navigation Sections */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3">
          {/* MVP Group */}
          <ul className="space-y-1">
            {MVP_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const domainTheme = getDomainTheme(item.domain);
              return (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    onClick={handleNavClick}
                    title={collapsed ? item.label : undefined}
                    className={({ isActive }) =>
                      cn(
                        'group flex h-10 items-center rounded-xl text-sm font-medium transition-colors',
                        collapsed ? 'justify-center px-0' : 'gap-3 px-3',
                        isActive
                          ? domainTheme.sidebarActive
                          : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/80 dark:hover:text-slate-100',
                      )
                    }
                  >
                    <Icon className="h-[19px] w-[19px] shrink-0" strokeWidth={1.9} />
                    {!collapsed && <span className="truncate">{item.label}</span>}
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
                      collapsed
                        ? `${item.label} — Em breve`
                        : 'Disponível na Fase 2'
                    }
                    className={cn(
                      'flex h-9 select-none items-center rounded-xl text-sm text-slate-400 opacity-75 dark:text-slate-500 cursor-not-allowed',
                      collapsed
                        ? 'justify-center px-0'
                        : 'justify-between gap-2 px-3',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} />
                      {!collapsed && (
                        <span className="truncate">{item.label}</span>
                      )}
                    </span>
                    {!collapsed && (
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
            <Link
              to="/settings#cloud-sync"
              onClick={handleNavClick}
              title={
                hasRemoteUpdate
                  ? 'Sincronizar — Backup mais recente disponível na nuvem'
                  : collapsed
                    ? 'Sincronizar na nuvem'
                    : undefined
              }
              aria-label={
                hasRemoteUpdate
                  ? 'Sincronizar na nuvem (novo backup disponível)'
                  : 'Sincronizar na nuvem'
              }
              className={cn(
                'relative flex h-9 items-center rounded-xl text-sm font-medium transition-colors',
                collapsed ? 'justify-center px-0' : 'justify-between gap-2 px-3',
                isCloudSyncRoute
                  ? getDomainTheme('dashboard').sidebarActive
                  : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/80 dark:hover:text-slate-100',
              )}
            >
              <span className="flex min-w-0 items-center gap-3">
                <span className="relative inline-flex shrink-0">
                  <Cloud className="h-[18px] w-[18px]" strokeWidth={1.9} />
                  {hasRemoteUpdate && (
                    <span
                      aria-hidden="true"
                      className="absolute -right-1 -top-1 flex h-2.5 w-2.5"
                    >
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-400 opacity-75" />
                      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-blue-600 ring-2 ring-white dark:bg-blue-400 dark:ring-slate-900" />
                    </span>
                  )}
                </span>
                {!collapsed && <span className="truncate">Sincronizar</span>}
              </span>
              {!collapsed && hasRemoteUpdate && (
                <span className="shrink-0 rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                  Novo
                </span>
              )}
            </Link>

            <NavLink
              to="/settings"
              onClick={handleNavClick}
              title={collapsed ? 'Configurações' : undefined}
              className={({ isActive }) =>
                cn(
                  'flex h-9 items-center rounded-xl text-sm font-medium transition-colors',
                  collapsed ? 'justify-center px-0' : 'gap-3 px-3',
                  isActive && !isCloudSyncRoute
                    ? getDomainTheme('settings').sidebarActive
                    : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/80 dark:hover:text-slate-100',
                )
              }
            >
              <Settings className="h-[18px] w-[18px] shrink-0" strokeWidth={1.9} />
              {!collapsed && <span className="truncate">Configurações</span>}
            </NavLink>

            <button
              type="button"
              onClick={() => {
                void handleRefresh();
                if (isMobile) onMobileClose?.();
              }}
              title={collapsed ? 'Recarregar dados' : undefined}
              aria-label="Recarregar dados"
              className={cn(
                'flex h-9 w-full items-center rounded-xl text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/80 dark:hover:text-slate-100 cursor-pointer',
                collapsed ? 'justify-center px-0' : 'gap-3 px-3',
              )}
            >
              <RefreshCw
                className={cn(
                  'h-[18px] w-[18px] shrink-0',
                  isRefreshing && 'animate-spin text-blue-600 dark:text-blue-400',
                )}
                strokeWidth={1.9}
              />
              {!collapsed && <span className="truncate">Recarregar</span>}
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              title={
                collapsed
                  ? theme === 'dark'
                    ? 'Mudar para tema claro'
                    : 'Mudar para tema escuro'
                  : undefined
              }
              aria-label={
                theme === 'dark'
                  ? 'Mudar para tema claro'
                  : 'Mudar para tema escuro'
              }
              className={cn(
                'flex h-9 w-full items-center rounded-xl text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/80 dark:hover:text-slate-100 cursor-pointer',
                collapsed ? 'justify-center px-0' : 'gap-3 px-3',
              )}
            >
              {theme === 'dark' ? (
                <Sun
                  className="h-[18px] w-[18px] shrink-0 text-amber-400"
                  strokeWidth={1.9}
                />
              ) : (
                <Moon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.9} />
              )}
              {!collapsed && (
                <span className="truncate">
                  {theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
                </span>
              )}
            </button>

            {isAuthenticated && (
              <button
                type="button"
                onClick={() => {
                  logoutMutation.mutate();
                  if (isMobile) onMobileClose?.();
                }}
                disabled={logoutMutation.isPending}
                title={authUsername ? `Sair (${authUsername})` : 'Sair'}
                aria-label={authUsername ? `Sair (${authUsername})` : 'Sair'}
                className={cn(
                  'flex h-9 w-full items-center rounded-xl text-sm font-medium text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-red-950/40 dark:hover:text-red-400 cursor-pointer',
                  collapsed ? 'justify-center px-0' : 'justify-between gap-2 px-3',
                )}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <LogOut className="h-[18px] w-[18px] shrink-0" strokeWidth={1.9} />
                  {!collapsed && <span className="truncate">Sair</span>}
                </span>
                {!collapsed && authUsername && (
                  <span className="max-w-[96px] truncate text-[11px] font-normal text-slate-400 dark:text-slate-500">
                    {authUsername}
                  </span>
                )}
              </button>
            )}
          </div>
        </div>
      </>
    );
  };

  return (
    <>
      {/* Desktop Sidebar (>= md): preserves 240px / 64px collapsible behavior */}
      <aside
        aria-label="Navegação principal"
        className={cn(
          'hidden shrink-0 flex-col border-r border-[var(--border-hairline)] bg-[var(--surface-card)] transition-[width] duration-200 ease-in-out md:flex',
          sidebarCollapsed ? 'w-16' : 'w-60',
        )}
      >
        {renderNavigationContent(sidebarCollapsed, false)}
      </aside>

      {/* Mobile Drawer (< md) */}
      <div
        aria-hidden={!mobileOpen}
        className={cn(
          'fixed inset-0 z-40 transition-opacity duration-200 md:hidden',
          mobileOpen
            ? 'pointer-events-auto opacity-100'
            : 'pointer-events-none opacity-0',
        )}
      >
        {/* Backdrop */}
        <div
          onClick={onMobileClose}
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
        />

        {/* Sliding Panel */}
        <aside
          aria-label="Menu de navegação móvel"
          className={cn(
            'fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r border-[var(--border-hairline)] bg-[var(--surface-card)] shadow-xl transition-transform duration-200 ease-out',
            mobileOpen ? 'translate-x-0' : '-translate-x-full',
          )}
        >
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-100 px-4 dark:border-slate-800">
            <span className="text-[16px] tracking-tight select-none">
              <span className="font-bold text-slate-900 dark:text-slate-100">
                minhas
              </span>
              <span className="font-semibold text-blue-600 dark:text-blue-400">
                finanças
              </span>
            </span>
            <button
              type="button"
              onClick={onMobileClose}
              aria-label="Fechar menu"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {renderNavigationContent(false, true)}
        </aside>
      </div>
    </>
  );
}
