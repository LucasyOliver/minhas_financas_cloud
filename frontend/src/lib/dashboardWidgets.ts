import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  BarChart3,
  CreditCard,
  Gauge,
  Landmark,
  LayoutGrid,
  PieChart,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';

export type DashboardWidgetId =
  | 'overview_kpis'
  | 'cash_flow'
  | 'monthly_savings'
  | 'category_ranking'
  | 'recurrence_donut'
  | 'cards_totals'
  | 'accounts_summary'
  | 'budgets_summary'
  | 'goals_summary'
  | 'expense_insights'
  | 'ai_assistant_preview';

export type WidgetSpan = 'narrow' | 'wide' | 'full';
export type OverviewKpisMode = '6' | '4';

export interface DashboardWidgetConfig {
  id: DashboardWidgetId;
  enabled: boolean;
  span: WidgetSpan;
}

export interface DashboardLayoutConfig {
  widgets: DashboardWidgetConfig[];
  overview_kpis_mode: OverviewKpisMode;
}

export interface DashboardWidgetMeta {
  id: DashboardWidgetId;
  title: string;
  description: string;
  category: string;
  icon: LucideIcon;
  defaultEnabled: boolean;
  defaultSpan: WidgetSpan;
}

export const WIDGET_SPAN_CLASSES: Record<WidgetSpan, string> = {
  narrow: 'col-span-12 lg:col-span-6 xl:col-span-5',
  wide: 'col-span-12 lg:col-span-6 xl:col-span-7',
  full: 'col-span-12 lg:col-span-12 xl:col-span-12',
};

export const WIDGET_SPAN_LABELS: Record<WidgetSpan, string> = {
  narrow: '1/2',
  wide: '2/3',
  full: 'Cheia',
};

export function getWidgetSpanClass(span: WidgetSpan): string {
  return WIDGET_SPAN_CLASSES[span] ?? WIDGET_SPAN_CLASSES.wide;
}

export const DASHBOARD_WIDGET_ORDER: readonly DashboardWidgetId[] = [
  'overview_kpis',
  'cash_flow',
  'monthly_savings',
  'category_ranking',
  'recurrence_donut',
  'cards_totals',
  'accounts_summary',
  'budgets_summary',
  'goals_summary',
  'expense_insights',
  'ai_assistant_preview',
] as const;

export const DASHBOARD_WIDGET_META: Record<
  DashboardWidgetId,
  DashboardWidgetMeta
> = {
  overview_kpis: {
    id: 'overview_kpis',
    title: 'Visão geral (KPIs)',
    description: 'Indicadores principais de saldo, receitas, despesas, faturas e economia.',
    category: 'Resumo',
    icon: LayoutGrid,
    defaultEnabled: true,
    defaultSpan: 'full',
  },
  cash_flow: {
    id: 'cash_flow',
    title: 'Fluxo de caixa',
    description: 'Comparativo consolidado e previsto dos últimos 6 meses.',
    category: 'Fluxo & Economia',
    icon: TrendingUp,
    defaultEnabled: true,
    defaultSpan: 'wide',
  },
  monthly_savings: {
    id: 'monthly_savings',
    title: 'Economia mensal',
    description: 'Medidor da taxa de economia com receitas e despesas consideradas.',
    category: 'Fluxo & Economia',
    icon: Gauge,
    defaultEnabled: true,
    defaultSpan: 'narrow',
  },
  category_ranking: {
    id: 'category_ranking',
    title: 'Ranking categorias',
    description: 'Principais categorias de despesa ordenadas por volume no período.',
    category: 'Despesas',
    icon: BarChart3,
    defaultEnabled: true,
    defaultSpan: 'wide',
  },
  recurrence_donut: {
    id: 'recurrence_donut',
    title: 'Despesas por recorrência',
    description: 'Distribuição entre gastos fixos, parcelados e variáveis.',
    category: 'Despesas',
    icon: PieChart,
    defaultEnabled: true,
    defaultSpan: 'narrow',
  },
  cards_totals: {
    id: 'cards_totals',
    title: 'Totais dos cartões',
    description: 'Limite total, utilização consolidada e faturas ativas do mês.',
    category: 'Contas & Cartões',
    icon: CreditCard,
    defaultEnabled: true,
    defaultSpan: 'wide',
  },
  accounts_summary: {
    id: 'accounts_summary',
    title: 'Contas',
    description: 'Resumo de receitas, despesas, saldo atual e previsto por conta.',
    category: 'Contas & Cartões',
    icon: Landmark,
    defaultEnabled: true,
    defaultSpan: 'narrow',
  },
  budgets_summary: {
    id: 'budgets_summary',
    title: 'Orçamentos de despesas',
    description: 'Acompanhamento de limites configurados e marcador de hoje.',
    category: 'Planejamento',
    icon: Target,
    defaultEnabled: true,
    defaultSpan: 'wide',
  },
  goals_summary: {
    id: 'goals_summary',
    title: 'Objetivos',
    description: 'Progresso dos objetivos financeiros ativos e metas prioritárias.',
    category: 'Planejamento',
    icon: Target,
    defaultEnabled: true,
    defaultSpan: 'narrow',
  },
  expense_insights: {
    id: 'expense_insights',
    title: 'Dados sobre despesas',
    description: 'Ritmo de gastos de hoje, ontem, semana, mês e média diária.',
    category: 'Despesas',
    icon: Activity,
    defaultEnabled: true,
    defaultSpan: 'narrow',
  },
  ai_assistant_preview: {
    id: 'ai_assistant_preview',
    title: 'Assistente IA (Em breve)',
    description: 'Prévia do assistente financeiro planejado para a Fase 2.',
    category: 'Experimental',
    icon: Sparkles,
    defaultEnabled: false,
    defaultSpan: 'narrow',
  },
};

export const DEFAULT_DASHBOARD_LAYOUT: DashboardLayoutConfig = {
  widgets: DASHBOARD_WIDGET_ORDER.map((id) => ({
    id,
    enabled: DASHBOARD_WIDGET_META[id].defaultEnabled,
    span: DASHBOARD_WIDGET_META[id].defaultSpan,
  })),
  overview_kpis_mode: '6',
};

const VALID_WIDGET_IDS = new Set<string>(DASHBOARD_WIDGET_ORDER);
const VALID_SPANS = new Set<string>(['narrow', 'wide', 'full']);

function isDashboardWidgetId(value: unknown): value is DashboardWidgetId {
  return typeof value === 'string' && VALID_WIDGET_IDS.has(value);
}

function isWidgetSpan(value: unknown): value is WidgetSpan {
  return typeof value === 'string' && VALID_SPANS.has(value);
}

function cloneDefaultLayout(): DashboardLayoutConfig {
  return {
    widgets: DEFAULT_DASHBOARD_LAYOUT.widgets.map((w) => ({ ...w })),
    overview_kpis_mode: DEFAULT_DASHBOARD_LAYOUT.overview_kpis_mode,
  };
}

/**
 * Mescla de forma resiliente o layout salvo nas preferências do perfil com o
 * catálogo atual de widgets:
 * - Preserva ordem, visibilidade e largura válidos salvos pelo usuário;
 * - Acrescenta automaticamente novos widgets que ainda não existiam no JSON salvo;
 * - Descarta IDs desconhecidos, duplicados ou entradas malformadas.
 */
export function resolveDashboardLayout(
  raw: Record<string, unknown> | null | undefined,
): DashboardLayoutConfig {
  if (!raw || typeof raw !== 'object') {
    return cloneDefaultLayout();
  }

  const overviewMode: OverviewKpisMode =
    raw.overview_kpis_mode === '4' || raw.overview_kpis_mode === '6'
      ? raw.overview_kpis_mode
      : DEFAULT_DASHBOARD_LAYOUT.overview_kpis_mode;

  if (!Array.isArray(raw.widgets)) {
    return {
      widgets: DEFAULT_DASHBOARD_LAYOUT.widgets.map((w) => ({ ...w })),
      overview_kpis_mode: overviewMode,
    };
  }

  const resolvedWidgets: DashboardWidgetConfig[] = [];
  const seen = new Set<DashboardWidgetId>();

  for (const item of raw.widgets) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Record<string, unknown>;
    if (!isDashboardWidgetId(candidate.id)) continue;
    if (seen.has(candidate.id)) continue;

    seen.add(candidate.id);
    const meta = DASHBOARD_WIDGET_META[candidate.id];
    const enabled =
      typeof candidate.enabled === 'boolean'
        ? candidate.enabled
        : meta.defaultEnabled;
    const span: WidgetSpan = isWidgetSpan(candidate.span)
      ? candidate.span
      : meta.defaultSpan;

    resolvedWidgets.push({
      id: candidate.id,
      enabled,
      span,
    });
  }

  // Acrescenta automaticamente qualquer widget do catálogo ausente no JSON salvo
  for (const id of DASHBOARD_WIDGET_ORDER) {
    if (!seen.has(id)) {
      const meta = DASHBOARD_WIDGET_META[id];
      resolvedWidgets.push({
        id,
        enabled: meta.defaultEnabled,
        span: meta.defaultSpan,
      });
    }
  }

  return {
    widgets: resolvedWidgets,
    overview_kpis_mode: overviewMode,
  };
}

export function serializeDashboardLayout(
  layout: DashboardLayoutConfig,
): Record<string, unknown> {
  return {
    widgets: layout.widgets.map((w) => ({
      id: w.id,
      enabled: w.enabled,
      span: w.span,
    })),
    overview_kpis_mode: layout.overview_kpis_mode,
  };
}
