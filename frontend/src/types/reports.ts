import type { AccountSummaryOut, AccountsTotalsOut } from '@/types/accounts';
import type { BudgetEvaluatedOut, DateReference } from '@/types/budgets';
import type { BalanceConfigOut, BudgetForecastMode } from '@/types/profiles';
import type { RecurrenceType, TransactionOut } from '@/types/transactions';

export interface KpiMetricOut {
  amount_cents: number;
  vs_previous_month_percent: number | null;
}

export interface CategoryRankItemOut {
  category_id: number;
  name: string;
  icon: string;
  color: string;
  total_cents: number;
  percent: number;
}

export interface RecurrenceBreakdownOut {
  total_cents: number;
  fixed_cents: number;
  fixed_percent: number;
  installment_cents: number;
  installment_percent: number;
  variable_cents: number;
  variable_percent: number;
}

export interface CashFlowPointOut {
  label: string;
  month: string;
  income_cents: number;
  expense_cents: number;
  balance_cents: number;
  net_cents: number;
  effective_income_cents: number;
  effective_expense_cents: number;
  effective_net_cents: number;
  projected_income_cents: number;
  projected_expense_cents: number;
  projected_net_cents: number;
}

export interface SavingsSummaryOut {
  income_cents: number;
  expense_cents: number;
  saved_cents: number;
  savings_rate_percent: number;
  income_count: number;
  expense_count: number;
}

export type DashboardCardInvoiceStatus =
  | 'open'
  | 'closed'
  | 'partial'
  | 'paid'
  | 'none';

export interface CardMiniSummaryOut {
  id: number;
  name: string;
  brand: string;
  institution: string;
  icon: string;
  color: string;
  credit_limit_cents: number;
  used_limit_cents: number;
  available_limit_cents: number;
  invoice_total_cents: number;
  invoice_unpaid_cents: number;
  invoice_status: DashboardCardInvoiceStatus;
}

export interface DashboardCardsTotalsOut {
  active_cards_count: number;
  total_limit_cents: number;
  used_limit_cents: number;
  available_limit_cents: number;
  utilization_percent: number;
  current_month_invoices_cents: number;
  unpaid_invoices_cents: number;
  cards: CardMiniSummaryOut[];
}

export interface ExpenseInsightsOut {
  reference_date: string;
  is_current_month: boolean;
  today_cents: number;
  yesterday_cents: number;
  today_vs_yesterday_percent: number | null;
  this_week_cents: number;
  previous_week_cents: number;
  this_week_vs_previous_percent: number | null;
  this_month_cents: number;
  previous_month_cents: number;
  this_month_vs_previous_percent: number | null;
  daily_average_cents: number;
}

export interface BalanceTimelineOut {
  opening_cents: number;
  current_cents: number;
  projected_cents: number;
}

export interface SparklinePointOut {
  date: string;
  label_month_day: string;
  label_weekday: string;
  balance_cents: number;
  delta_cents: number;
}

export interface BalanceBreakdownOut {
  year: number;
  month: number;
  date_reference: DateReference;
  include_pending: boolean;
  include_opening_balance: boolean;
  accumulate_future_balance: boolean;
  budget_forecast_mode: BudgetForecastMode;

  opening_cents: number;
  effective_income_cents: number;
  ignored_income_cents: number;
  effective_transfers_in_cents: number;
  effective_transfers_out_cents: number;
  effective_expense_cents: number;
  ignored_expense_cents: number;
  paid_invoices_cents: number;
  current_balance_cents: number;

  pending_income_cents: number;
  pending_ignored_income_cents: number;
  pending_transfers_in_cents: number;
  pending_transfers_out_cents: number;
  pending_expense_cents: number;
  pending_ignored_expense_cents: number;
  open_invoices_cents: number;
  forecast_budgets_income_cents: number;
  forecast_budgets_expense_cents: number;
  forecast_budgets_impact_cents: number;
  projected_balance_cents: number;

  excluded_accounts_balance_cents: number;
  excluded_accounts_projected_cents: number;
}

export interface DashboardKpisOut {
  accounts_balance: KpiMetricOut;
  total_received: KpiMetricOut;
  total_spent: KpiMetricOut;
  total_invoices: KpiMetricOut;
}

export interface TransfersSummaryOut {
  saved_cents: number;
  withdrawal_cents: number;
  neutral_transfer_cents: number;
}

export interface GoalDashboardMiniOut {
  id: number;
  name: string;
  icon: string;
  color: string;
  target_cents: number;
  current_cents: number;
  remaining_cents: number;
  progress_percent: number;
  target_date: string | null;
  days_remaining: number | null;
  ideal_monthly_cents: number | null;
}

export interface GoalsDashboardSummaryOut {
  active_count: number;
  completed_count: number;
  total_target_cents: number;
  total_current_cents: number;
  overall_progress_percent: number;
  top_goals: GoalDashboardMiniOut[];
}

export interface DashboardOut {
  year: number;
  month: int;
  balance_timeline: BalanceTimelineOut;
  balance_sparkline: SparklinePointOut[];
  hero_income_cents: number;
  hero_expense_cents: number;
  balance_config: BalanceConfigOut;
  kpis: DashboardKpisOut;
  category_ranking: CategoryRankItemOut[];
  category_ranking_total_cents: number;
  budgets: BudgetEvaluatedOut[];
  today_marker_percent: number | null;
  expenses_by_recurrence: RecurrenceBreakdownOut;
  accounts: AccountSummaryOut[];
  accounts_totals: AccountsTotalsOut;
  cash_flow: CashFlowPointOut[];
  transfers_summary: TransfersSummaryOut;
  savings_summary: SavingsSummaryOut;
  cards_totals: DashboardCardsTotalsOut;
  expense_insights: ExpenseInsightsOut;
  goals_summary: GoalsDashboardSummaryOut;
}

type int = number;

export type AnalyticsTab = 'expense' | 'income' | 'other';
export type EvolutionGranularity = 'daily' | 'monthly';

export interface BalanceProjectionParams {
  year?: number;
  month?: number;
  months?: number;
  include_opening_balance?: boolean;
  include_budgets?: boolean;
  date_reference?: DateReference;
}

export interface BalanceProjectionMonthOut {
  month: string;
  year: number;
  month_number: number;
  label: string;
  is_current_month: boolean;
  income_cents: number;
  expense_cents: number;
  net_cents: number;
  projected_balance_cents: number;
  materialized_income_cents: number;
  virtual_recurrence_income_cents: number;
  budget_income_cents: number;
  materialized_expense_cents: number;
  virtual_recurrence_expense_cents: number;
  card_invoices_cents: number;
  budget_expense_cents: number;
}

export interface BalanceProjectionOut {
  start_year: number;
  start_month: number;
  months_count: number;
  include_opening_balance: boolean;
  include_budgets: boolean;
  budget_forecast_mode: BudgetForecastMode;
  opening_balance_cents: number;
  actual_opening_balance_cents: number;
  ending_balance_cents: number;
  lowest_balance_cents: number;
  lowest_balance_month: string | null;
  highest_balance_cents: number;
  highest_balance_month: string | null;
  total_income_cents: number;
  total_expense_cents: number;
  total_net_cents: number;
  has_negative_balance: boolean;
  points: BalanceProjectionMonthOut[];
}

export interface AnalyticsOverviewOut {
  year: number;
  month: number;
  tab: AnalyticsTab;
  total_cents: number;
  category_ranking: CategoryRankItemOut[];
  all_categories: CategoryRankItemOut[];
  recurrence_breakdown: RecurrenceBreakdownOut;
  default_category_id: number | null;
  cash_flow: CashFlowPointOut[];
  transfers_summary: TransfersSummaryOut;
}

export interface CategoryEvolutionPointOut {
  label: string;
  period: string;
  total_cents: number;
}

export interface CategoryEvolutionOut {
  category_id: number;
  category_name: string;
  category_icon: string;
  category_color: string;
  granularity: EvolutionGranularity;
  total_cents: number;
  series: CategoryEvolutionPointOut[];
  subcategories: CategoryRankItemOut[];
}

export type ReportType = 'expense' | 'income' | 'cashflow' | 'all';
export type ReportStatusFilter = 'all' | 'effective' | 'pending';
export type ReportSortBy =
  | 'due_asc'
  | 'due_desc'
  | 'transaction_desc'
  | 'amount_desc'
  | 'amount_asc';
export type ReportGroupBy =
  | 'none'
  | 'category'
  | 'subcategory'
  | 'account'
  | 'card'
  | 'tag';
export type ReportChartType =
  | 'horizontal_bar'
  | 'vertical_bar'
  | 'donut'
  | 'daily_evolution'
  | 'monthly_evolution';

export interface ReportFilterIn {
  report_type: ReportType;
  date_start: string;
  date_end: string;
  date_reference: DateReference;
  status: ReportStatusFilter;
  include_pending: boolean;
  recurrence_types: RecurrenceType[];
  sort_by: ReportSortBy;
  group_by: ReportGroupBy;
  chart_type: ReportChartType;
  category_ids: number[];
  tag_ids: number[];
  account_ids: number[];
  credit_card_ids: number[];
  debit_only: boolean;
  compare_previous_period?: boolean;
}

export interface ReportGroupItemOut {
  key: string;
  label: string;
  icon: string | null;
  color: string | null;
  total_cents: number;
  percent: number;
  transaction_count: number;
  previous_total_cents?: number | null;
  delta_cents?: number | null;
  delta_percent?: number | null;
}

export interface ReportComparisonOut {
  previous_date_start: string;
  previous_date_end: string;
  previous_total_cents: number;
  delta_cents: number;
  delta_percent: number | null;
}

export interface ReportSeriesPointOut {
  period: string;
  income_cents: number;
  expense_cents: number;
  net_cents: number;
}

export interface ReportQueryOut {
  total_cents: number;
  total_income_cents: number;
  total_expense_cents: number;
  saved_cents: number;
  withdrawal_cents: number;
  groups: ReportGroupItemOut[];
  series: ReportSeriesPointOut[];
  transactions: TransactionOut[];
  comparison?: ReportComparisonOut | null;
}

export interface SavedFilterIn {
  name: string;
  report_type?: ReportType;
  filter_config: ReportFilterIn;
  is_favorite?: boolean;
}

export interface SavedFilterPatchIn {
  name?: string | null;
  report_type?: ReportType | null;
  filter_config?: ReportFilterIn | null;
  is_favorite?: boolean | null;
}

export interface SavedFilterOut {
  id: number;
  name: string;
  report_type: ReportType;
  filter_config: ReportFilterIn;
  is_favorite: boolean;
  created_at: string;
}
