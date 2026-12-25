import { Link, useLocation } from 'react-router-dom';
import {
  Calculator,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Menu,
  Plus,
  Search,
  X,
} from 'lucide-react';

import { ProfileSelector } from '@/components/layout/ProfileSelector';
import { QuotesPopover } from '@/components/market/QuotesPopover';
import { getDomainTheme } from '@/lib/domainTheme';
import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';

const MONTH_NAMES = [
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
];

const SEARCHABLE_PREFIXES = ['/accounts', '/transactions', '/categories', '/tags'];

function BrandMark() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect x="4" y="13" width="4.5" height="8" rx="1.2" fill="#F59E0B" />
      <rect x="11.5" y="9" width="4.5" height="12" rx="1.2" fill="#2563EB" />
      <rect x="19" y="5" width="4.5" height="16" rx="1.2" fill="#10B981" />
      <path
        d="M3.5 22.5C9.5 25 18 24.5 24.5 20"
        stroke="#2563EB"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M21.5 19.2L25 19.6L23.7 22.8"
        stroke="#2563EB"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export interface TopbarProps {
  mobileMenuOpen?: boolean;
  onToggleMobileMenu?: () => void;
}

export function Topbar({
  mobileMenuOpen = false,
  onToggleMobileMenu,
}: TopbarProps = {}) {
  const location = useLocation();
  const {
    year,
    month,
    goToPrevMonth,
    goToNextMonth,
    goToCurrentMonth,
    toggleSidebar,
    sidebarCollapsed,
    privacyMode,
    togglePrivacyMode,
    calculatorOpen,
    toggleCalculator,
    searchQuery,
    setSearchQuery,
    setQuickCreateOpen,
  } = useAppState();
  const marketTheme = getDomainTheme('market');

  const showSearch = SEARCHABLE_PREFIXES.some(
    (prefix) =>
      location.pathname === prefix ||
      location.pathname.startsWith(`${prefix}/`),
  );

  const now = new Date();
  const isCurrentMonth =
    year === now.getFullYear() && month === now.getMonth() + 1;

  const monthLabel = `${MONTH_NAMES[month - 1] ?? ''} / ${year}`;

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--surface-card)] px-2.5 sm:gap-4 sm:px-4">
      {/* Left: Sidebar toggle + Logo */}
      <div className="flex min-w-0 items-center gap-2 sm:gap-3">
        {/* Mobile drawer trigger (< md) */}
        <button
          type="button"
          onClick={onToggleMobileMenu}
          aria-label={mobileMenuOpen ? 'Fechar menu de navegação' : 'Abrir menu de navegação'}
          aria-expanded={mobileMenuOpen}
          title={mobileMenuOpen ? 'Fechar menu' : 'Abrir menu'}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 md:hidden cursor-pointer"
        >
          <Menu className="h-5 w-5" />
        </button>

        {/* Desktop collapse trigger (>= md) */}
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={sidebarCollapsed ? 'Expandir menu lateral' : 'Recolher menu lateral'}
          title={sidebarCollapsed ? 'Expandir menu lateral' : 'Recolher menu lateral'}
          className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 md:flex cursor-pointer"
        >
          <Menu className="h-5 w-5" />
        </button>

        <Link
          to="/"
          className="flex items-center gap-2 rounded-lg py-1 pr-1 sm:pr-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <BrandMark />
          <span className="hidden text-[17px] tracking-tight select-none min-[400px]:inline">
            <span className="font-bold text-slate-900 dark:text-slate-100">
              minhas
            </span>
            <span className="font-semibold text-blue-600 dark:text-blue-400">
              finanças
            </span>
          </span>
        </Link>
      </div>

      {/* Right: Contextual Search + Month Selector + Quick Add (+) + Profile Selector */}
      <div className="flex items-center gap-1.5 sm:gap-2.5">
        {showSearch && (
          <div className="relative hidden w-60 items-center sm:flex lg:w-72">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400 dark:text-slate-500" />
            <input
              id="topbar-search-input"
              type="text"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Pesquisar..."
              aria-label="Pesquisar"
              className="h-9 w-full rounded-full border border-transparent bg-slate-100/90 pl-9 pr-8 text-sm text-slate-800 placeholder:text-slate-400 transition-colors focus:border-blue-500/40 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Limpar busca"
                title="Limpar busca (Esc)"
                className="absolute right-2 flex h-5 w-5 items-center justify-center rounded-full text-slate-400 hover:bg-slate-200 hover:text-slate-600 dark:hover:bg-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Month Selector Pill */}
        <div className="flex h-9 items-center rounded-full bg-slate-100/90 px-1 dark:bg-slate-800">
          <button
            type="button"
            onClick={goToPrevMonth}
            aria-label="Mês anterior"
            title="Mês anterior ([ ou Alt+←)"
            className="flex h-7 w-7 items-center justify-center rounded-full text-slate-600 transition-colors hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-slate-100 cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={goToCurrentMonth}
            title={
              isCurrentMonth
                ? 'Mês atual'
                : 'Clique para voltar ao mês atual (T)'
            }
            className={cn(
              'min-w-[112px] rounded-full px-2 py-1 text-center text-xs font-medium transition-colors hover:bg-slate-200/70 sm:min-w-[136px] sm:px-2.5 sm:text-sm dark:hover:bg-slate-700/70 cursor-pointer',
              isCurrentMonth
                ? 'text-slate-800 dark:text-slate-100'
                : 'text-blue-600 dark:text-blue-400',
            )}
          >
            {monthLabel}
          </button>

          <button
            type="button"
            onClick={goToNextMonth}
            aria-label="Próximo mês"
            title="Próximo mês (] ou Alt+→)"
            className="flex h-7 w-7 items-center justify-center rounded-full text-slate-600 transition-colors hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-slate-100 cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {/* Market Quotes Quick Popover */}
        <QuotesPopover />

        {/* Quick Floating Calculator Toggle */}
        <button
          type="button"
          onClick={toggleCalculator}
          aria-pressed={calculatorOpen}
          aria-label={
            calculatorOpen
              ? 'Fechar calculadora rápida'
              : 'Abrir calculadora rápida'
          }
          title="Calculadora rápida (Shift+K)"
          className={cn(
            'flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer',
            calculatorOpen
              ? marketTheme.pillActive
              : 'border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100',
          )}
        >
          <Calculator className="h-4 w-4 shrink-0" strokeWidth={2} />
        </button>

        {/* Privacy Mode Toggle */}
        <button
          type="button"
          onClick={togglePrivacyMode}
          aria-pressed={privacyMode}
          aria-label={
            privacyMode ? 'Desativar modo privado' : 'Ativar modo privado'
          }
          title="Modo privado (Shift+P)"
          className={cn(
            'flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer',
            privacyMode
              ? 'border-amber-500/25 bg-amber-500/12 px-2.5 text-amber-700 hover:bg-amber-500/20 dark:border-amber-400/25 dark:bg-amber-400/15 dark:text-amber-300 dark:hover:bg-amber-400/20'
              : 'w-9 border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100',
          )}
        >
          {privacyMode ? (
            <>
              <EyeOff className="h-4 w-4 shrink-0" strokeWidth={2} />
              <span className="hidden text-xs font-medium sm:inline">
                Privado
              </span>
            </>
          ) : (
            <Eye className="h-4 w-4 shrink-0" strokeWidth={2} />
          )}
        </button>

        {/* Circular Blue Quick-Create Button */}
        <button
          type="button"
          onClick={() => setQuickCreateOpen(true)}
          aria-label="Ação rápida"
          title="Ação rápida (N)"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white shadow-sm transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 cursor-pointer"
        >
          <Plus className="h-5 w-5" strokeWidth={2.25} />
        </button>

        {/* Profile Selector */}
        <ProfileSelector />
      </div>
    </header>
  );
}
