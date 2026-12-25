export type HeroSecondaryMode = 'opening_projected' | 'income_expense';
export type BudgetForecastMode = 'total_marked' | 'remaining_only';
export type SparklinePeriod = 'last_7_days' | 'current_week';
export type SparklineXAxis = 'month_days' | 'weekdays';
export type SparklineDateReference = 'transaction' | 'due';

export interface BalanceConfigOut {
  include_opening_balance: boolean;
  accumulate_future_balance: boolean;
  hero_secondary_mode: HeroSecondaryMode;
  include_income_budgets_in_forecast: boolean;
  include_expense_budgets_in_forecast: boolean;
  budget_forecast_mode: BudgetForecastMode;
  sparkline_enabled: boolean;
  sparkline_show_y_axis: boolean;
  sparkline_period: SparklinePeriod;
  sparkline_x_axis: SparklineXAxis;
  sparkline_date_reference: SparklineDateReference;
  sparkline_only_variable: boolean;
}

export interface BalanceConfigPatchIn {
  include_opening_balance?: boolean | null;
  accumulate_future_balance?: boolean | null;
  hero_secondary_mode?: HeroSecondaryMode | null;
  include_income_budgets_in_forecast?: boolean | null;
  include_expense_budgets_in_forecast?: boolean | null;
  budget_forecast_mode?: BudgetForecastMode | null;
  sparkline_enabled?: boolean | null;
  sparkline_show_y_axis?: boolean | null;
  sparkline_period?: SparklinePeriod | null;
  sparkline_x_axis?: SparklineXAxis | null;
  sparkline_date_reference?: SparklineDateReference | null;
  sparkline_only_variable?: boolean | null;
}

export interface ProfilePreferencesOut {
  balance_config: BalanceConfigOut;
  privacy_mode_default: boolean;
  show_percentages_in_privacy: boolean;
  dashboard_layout: Record<string, unknown> | null;
}

export interface ProfilePreferencesPatchIn {
  balance_config?: BalanceConfigPatchIn | null;
  privacy_mode_default?: boolean | null;
  show_percentages_in_privacy?: boolean | null;
  dashboard_layout?: Record<string, unknown> | null;
}

export const DEFAULT_BALANCE_CONFIG: BalanceConfigOut = {
  include_opening_balance: true,
  accumulate_future_balance: true,
  hero_secondary_mode: 'opening_projected',
  include_income_budgets_in_forecast: true,
  include_expense_budgets_in_forecast: true,
  budget_forecast_mode: 'remaining_only',
  sparkline_enabled: true,
  sparkline_show_y_axis: false,
  sparkline_period: 'last_7_days',
  sparkline_x_axis: 'month_days',
  sparkline_date_reference: 'due',
  sparkline_only_variable: false,
};

export interface ProfileOut {
  id: number;
  name: string;
  icon: string;
  color: string;
  is_default: boolean;
  is_archived: boolean;
  preferences: ProfilePreferencesOut;
  created_at: string;
}

export interface ProfileIn {
  name: string;
  icon?: string;
  color?: string;
  is_default?: boolean;
}

export interface ProfilePatchIn {
  name?: string;
  icon?: string;
  color?: string;
  is_default?: boolean;
}
