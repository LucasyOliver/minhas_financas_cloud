export type BudgetType = 'expense' | 'income';
export type BudgetScope = 'general' | 'category' | 'subcategory';
export type BudgetPeriodType = 'monthly' | 'custom';
export type DateReference = 'transaction' | 'due' | 'effective';
export type BudgetAlertStatus = 'ok' | 'warning' | 'exceeded';

export interface BudgetIn {
  name: string;
  budget_type?: BudgetType;
  scope: BudgetScope;
  category_id?: number | null;
  period_type?: BudgetPeriodType;
  start_month?: string | null;
  custom_start_date?: string | null;
  custom_end_date?: string | null;
  limit_cents?: number | null;
  date_reference?: DateReference;
  alert_threshold_percent?: number;
  include_in_forecast?: boolean;
  color?: string;
  icon?: string;
  alert_enabled?: boolean;
  show_on_dashboard?: boolean;
  is_percentage_of_income?: boolean;
  percentage_of_income_bps?: number | null;
  include_ignored_transactions?: boolean;
  ignore_in_breakdown?: boolean;
  tag_ids?: number[];
  credit_card_ids?: number[];
}

export type BudgetCreateIn = BudgetIn;

export interface BudgetPatchIn {
  name?: string | null;
  limit_cents?: number | null;
  effective_from_month?: string | null;
  date_reference?: DateReference | null;
  alert_threshold_percent?: number | null;
  include_in_forecast?: boolean | null;
  color?: string | null;
  icon?: string | null;
  alert_enabled?: boolean | null;
  show_on_dashboard?: boolean | null;
  is_percentage_of_income?: boolean | null;
  percentage_of_income_bps?: number | null;
  include_ignored_transactions?: boolean | null;
  ignore_in_breakdown?: boolean | null;
  tag_ids?: number[] | null;
  credit_card_ids?: number[] | null;
}

export interface BudgetArchiveIn {
  archived_from_month?: string | null;
}

export interface BudgetEvaluatedOut {
  id: number;
  name: string;
  budget_type: BudgetType;
  scope: BudgetScope;
  category_id: number | null;
  category_icon: string | null;
  category_color: string | null;
  color: string;
  icon: string;
  effective_color: string;
  effective_icon: string;
  period_type: BudgetPeriodType;
  start_month: string | null;
  custom_start_date: string | null;
  custom_end_date: string | null;
  date_reference: DateReference;
  alert_threshold_percent: number;
  alert_enabled: boolean;
  alert_triggered: boolean;
  include_in_forecast: boolean;
  show_on_dashboard: boolean;
  is_percentage_of_income: boolean;
  percentage_of_income_bps: number | null;
  income_base_cents: number | null;
  include_ignored_transactions: boolean;
  ignore_in_breakdown: boolean;
  is_archived: boolean;
  archived_from_month: string | null;
  tag_ids: number[];
  credit_card_ids: number[];
  limit_cents: number;
  spent_effective_cents: number;
  spent_total_cents: number;
  current_balance_cents: number;
  projected_balance_cents: number;
  utilization_percent: number;
  alert_status: BudgetAlertStatus;
}

export type BudgetOut = BudgetEvaluatedOut;

export interface BudgetsListOut {
  items: BudgetEvaluatedOut[];
  today_marker_percent: number | null;
}
