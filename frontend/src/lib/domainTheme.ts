export type DomainKey =
  | 'dashboard'
  | 'accounts'
  | 'transactions'
  | 'expenses'
  | 'income'
  | 'cards'
  | 'budgets'
  | 'goals'
  | 'analytics'
  | 'reports'
  | 'market'
  | 'categories'
  | 'tags'
  | 'loans'
  | 'notes'
  | 'settings';

export interface DomainTheme {
  /** Barra vertical fina de 3px no cabeçalho de página/seção */
  bar: string;
  /** Avatar ou badge tintado ~12% com contraste WCAG AA em Light & Dark */
  badge: string;
  /** Tab ou segmented pill ativo com fundo ~12%, texto e borda sutil */
  pillActive: string;
  /** Botão primário contextual (CTA) */
  cta: string;
  /** Item ativo na Sidebar com fundo tintado suave ~12% */
  sidebarActive: string;
  /** Cor de texto de acento do domínio */
  text: string;
}

const BLUE_THEME: DomainTheme = {
  bar: 'bg-blue-500',
  badge: 'bg-blue-500/12 text-blue-700 dark:bg-blue-400/15 dark:text-blue-300',
  pillActive:
    'bg-blue-500/12 text-blue-700 border-blue-500/25 dark:bg-blue-400/15 dark:text-blue-300 dark:border-blue-400/25',
  cta: 'bg-blue-600 hover:bg-blue-700 text-white',
  sidebarActive:
    'bg-blue-500/12 text-blue-700 dark:bg-blue-400/15 dark:text-blue-300',
  text: 'text-blue-700 dark:text-blue-300',
};

const INDIGO_THEME: DomainTheme = {
  bar: 'bg-indigo-500',
  badge:
    'bg-indigo-500/12 text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-300',
  pillActive:
    'bg-indigo-500/12 text-indigo-700 border-indigo-500/25 dark:bg-indigo-400/15 dark:text-indigo-300 dark:border-indigo-400/25',
  cta: 'bg-indigo-600 hover:bg-indigo-700 text-white',
  sidebarActive:
    'bg-indigo-500/12 text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-300',
  text: 'text-indigo-700 dark:text-indigo-300',
};

const RED_THEME: DomainTheme = {
  bar: 'bg-red-500',
  badge: 'bg-red-500/12 text-red-700 dark:bg-red-400/15 dark:text-red-300',
  pillActive:
    'bg-red-500/12 text-red-700 border-red-500/25 dark:bg-red-400/15 dark:text-red-300 dark:border-red-400/25',
  cta: 'bg-red-600 hover:bg-red-700 text-white',
  sidebarActive:
    'bg-red-500/12 text-red-700 dark:bg-red-400/15 dark:text-red-300',
  text: 'text-red-700 dark:text-red-300',
};

const EMERALD_THEME: DomainTheme = {
  bar: 'bg-emerald-500',
  badge:
    'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300',
  pillActive:
    'bg-emerald-500/12 text-emerald-700 border-emerald-500/25 dark:bg-emerald-400/15 dark:text-emerald-300 dark:border-emerald-400/25',
  cta: 'bg-emerald-600 hover:bg-emerald-700 text-white',
  sidebarActive:
    'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300',
  text: 'text-emerald-700 dark:text-emerald-300',
};

const VIOLET_THEME: DomainTheme = {
  bar: 'bg-violet-500',
  badge:
    'bg-violet-500/12 text-violet-700 dark:bg-violet-400/15 dark:text-violet-300',
  pillActive:
    'bg-violet-500/12 text-violet-700 border-violet-500/25 dark:bg-violet-400/15 dark:text-violet-300 dark:border-violet-400/25',
  cta: 'bg-violet-600 hover:bg-violet-700 text-white',
  sidebarActive:
    'bg-violet-500/12 text-violet-700 dark:bg-violet-400/15 dark:text-violet-300',
  text: 'text-violet-700 dark:text-violet-300',
};

const AMBER_THEME: DomainTheme = {
  bar: 'bg-amber-500',
  badge:
    'bg-amber-500/12 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300',
  pillActive:
    'bg-amber-500/12 text-amber-700 border-amber-500/25 dark:bg-amber-400/15 dark:text-amber-300 dark:border-amber-400/25',
  cta: 'bg-amber-700 hover:bg-amber-800 text-white',
  sidebarActive:
    'bg-amber-500/12 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300',
  text: 'text-amber-700 dark:text-amber-300',
};

const GOALS_GOLD_THEME: DomainTheme = {
  bar: 'bg-[#DF9A26] dark:bg-amber-400',
  badge:
    'bg-[#DF9A26]/12 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300',
  pillActive:
    'bg-[#DF9A26]/14 text-amber-800 border-[#DF9A26]/35 dark:bg-amber-400/15 dark:text-amber-300 dark:border-amber-400/30',
  cta: 'bg-amber-600 hover:bg-amber-700 text-white dark:bg-[#DF9A26] dark:hover:bg-amber-500 dark:text-slate-950',
  sidebarActive:
    'bg-[#DF9A26]/14 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300',
  text: 'text-amber-700 dark:text-amber-300',
};

const SKY_THEME: DomainTheme = {
  bar: 'bg-sky-500',
  badge: 'bg-sky-500/12 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300',
  pillActive:
    'bg-sky-500/12 text-sky-700 border-sky-500/25 dark:bg-sky-400/15 dark:text-sky-300 dark:border-sky-400/25',
  cta: 'bg-sky-700 hover:bg-sky-800 text-white',
  sidebarActive:
    'bg-sky-500/12 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300',
  text: 'text-sky-700 dark:text-sky-300',
};

const TEAL_THEME: DomainTheme = {
  bar: 'bg-teal-500',
  badge: 'bg-teal-500/12 text-teal-700 dark:bg-teal-400/15 dark:text-teal-300',
  pillActive:
    'bg-teal-500/12 text-teal-700 border-teal-500/25 dark:bg-teal-400/15 dark:text-teal-300 dark:border-teal-400/25',
  cta: 'bg-teal-700 hover:bg-teal-800 text-white',
  sidebarActive:
    'bg-teal-500/12 text-teal-700 dark:bg-teal-400/15 dark:text-teal-300',
  text: 'text-teal-700 dark:text-teal-300',
};

const ROSE_THEME: DomainTheme = {
  bar: 'bg-rose-500',
  badge: 'bg-rose-500/12 text-rose-700 dark:bg-rose-400/15 dark:text-rose-300',
  pillActive:
    'bg-rose-500/12 text-rose-700 border-rose-500/25 dark:bg-rose-400/15 dark:text-rose-300 dark:border-rose-400/25',
  cta: 'bg-rose-600 hover:bg-rose-700 text-white',
  sidebarActive:
    'bg-rose-500/12 text-rose-700 dark:bg-rose-400/15 dark:text-rose-300',
  text: 'text-rose-700 dark:text-rose-300',
};

const SLATE_THEME: DomainTheme = {
  bar: 'bg-slate-500',
  badge:
    'bg-slate-500/12 text-slate-700 dark:bg-slate-400/15 dark:text-slate-200',
  pillActive:
    'bg-slate-500/12 text-slate-800 border-slate-500/25 dark:bg-slate-400/15 dark:text-slate-200 dark:border-slate-400/25',
  cta: 'bg-slate-700 hover:bg-slate-800 text-white',
  sidebarActive:
    'bg-slate-500/12 text-slate-800 dark:bg-slate-400/15 dark:text-slate-200',
  text: 'text-slate-700 dark:text-slate-300',
};

const MARKET_SAPPHIRE_THEME: DomainTheme = {
  bar: 'bg-blue-600 dark:bg-blue-400',
  badge:
    'bg-blue-600/12 text-blue-700 dark:bg-blue-400/15 dark:text-blue-300',
  pillActive:
    'bg-blue-600/12 text-blue-700 border-blue-600/25 dark:bg-blue-400/15 dark:text-blue-300 dark:border-blue-400/30',
  cta: 'bg-blue-600 hover:bg-blue-700 text-white dark:bg-blue-500 dark:hover:bg-blue-600',
  sidebarActive:
    'bg-blue-600/12 text-blue-700 dark:bg-blue-400/15 dark:text-blue-300',
  text: 'text-blue-700 dark:text-blue-300',
};

const LOANS_PETROL_THEME: DomainTheme = {
  bar: 'bg-cyan-600 dark:bg-cyan-400',
  badge: 'bg-cyan-600/12 text-cyan-800 dark:bg-cyan-400/15 dark:text-cyan-300',
  pillActive:
    'bg-cyan-600/12 text-cyan-800 border-cyan-600/25 dark:bg-cyan-400/15 dark:text-cyan-300 dark:border-cyan-400/30',
  cta: 'bg-cyan-700 hover:bg-cyan-800 text-white dark:bg-cyan-500 dark:hover:bg-cyan-600 dark:text-slate-950',
  sidebarActive:
    'bg-cyan-600/12 text-cyan-800 dark:bg-cyan-400/15 dark:text-cyan-300',
  text: 'text-cyan-700 dark:text-cyan-300',
};

const NOTES_EMERALD_THEME: DomainTheme = {
  bar: 'bg-emerald-600 dark:bg-emerald-400',
  badge:
    'bg-emerald-600/12 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300',
  pillActive:
    'bg-emerald-600/12 text-emerald-800 border-emerald-600/25 dark:bg-emerald-400/15 dark:text-emerald-300 dark:border-emerald-400/30',
  cta: 'bg-emerald-700 hover:bg-emerald-800 text-white dark:bg-emerald-500 dark:hover:bg-emerald-600 dark:text-slate-950',
  sidebarActive:
    'bg-emerald-600/12 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300',
  text: 'text-emerald-700 dark:text-emerald-300',
};

export const DOMAIN_THEMES: Record<DomainKey, DomainTheme> = {
  dashboard: BLUE_THEME,
  accounts: BLUE_THEME,
  transactions: INDIGO_THEME,
  expenses: RED_THEME,
  income: EMERALD_THEME,
  cards: VIOLET_THEME,
  budgets: AMBER_THEME,
  goals: GOALS_GOLD_THEME,
  analytics: INDIGO_THEME,
  reports: SKY_THEME,
  market: MARKET_SAPPHIRE_THEME,
  categories: TEAL_THEME,
  tags: ROSE_THEME,
  loans: LOANS_PETROL_THEME,
  notes: NOTES_EMERALD_THEME,
  settings: SLATE_THEME,
};

export function getDomainTheme(domain: DomainKey): DomainTheme {
  return DOMAIN_THEMES[domain];
}

export function getDomainBarClass(domain: DomainKey): string {
  return `w-[3px] shrink-0 rounded-full ${DOMAIN_THEMES[domain].bar}`;
}
