from datetime import date, datetime
from typing import Literal

from ninja import Schema
from pydantic import Field

from apps.accounts.schemas import AccountsTotalsOut, AccountSummaryOut
from apps.profiles.schemas import BalanceConfigOut, BudgetForecastMode
from apps.transactions.schemas import (
    DateReference,
    RecurrenceTypeLiteral,
    TransactionOut,
)

try:
    from apps.budgets.schemas import BudgetEvaluatedOut
except ImportError:

    class BudgetEvaluatedOut(Schema):
        id: int
        name: str
        budget_type: Literal['expense', 'income']
        scope: Literal['general', 'category', 'subcategory']
        category_id: int | None
        category_icon: str | None
        category_color: str | None
        color: str = ''
        icon: str = ''
        effective_color: str = '#2563EB'
        effective_icon: str = 'piggy-bank'
        period_type: Literal['monthly', 'custom']
        start_month: str | None = None
        custom_start_date: date | None = None
        custom_end_date: date | None = None
        date_reference: DateReference
        alert_threshold_percent: int
        alert_enabled: bool = True
        alert_triggered: bool = False
        include_in_forecast: bool
        show_on_dashboard: bool = True
        is_percentage_of_income: bool = False
        percentage_of_income_bps: int | None = None
        income_base_cents: int | None = None
        include_ignored_transactions: bool = False
        ignore_in_breakdown: bool = False
        is_archived: bool = False
        archived_from_month: str | None = None
        tag_ids: list[int]
        credit_card_ids: list[int]
        limit_cents: int
        spent_effective_cents: int
        spent_total_cents: int
        current_balance_cents: int
        projected_balance_cents: int
        utilization_percent: float
        alert_status: Literal['ok', 'warning', 'exceeded']


AnalyticsTab = Literal['expense', 'income', 'other']
EvolutionGranularity = Literal['daily', 'monthly']
ReportType = Literal['expense', 'income', 'cashflow', 'all']
ReportStatusFilter = Literal['all', 'effective', 'pending']
ReportSortBy = Literal[
    'due_asc',
    'due_desc',
    'transaction_desc',
    'amount_desc',
    'amount_asc',
]
ReportGroupBy = Literal[
    'none',
    'category',
    'subcategory',
    'account',
    'card',
    'tag',
]
ReportChartType = Literal[
    'horizontal_bar',
    'vertical_bar',
    'donut',
    'daily_evolution',
    'monthly_evolution',
]


class KpiMetricOut(Schema):
    amount_cents: int
    vs_previous_month_percent: float | None


class CategoryRankItemOut(Schema):
    category_id: int
    name: str
    icon: str
    color: str
    total_cents: int
    percent: float


class RecurrenceBreakdownOut(Schema):
    total_cents: int
    fixed_cents: int
    fixed_percent: float
    installment_cents: int
    installment_percent: float
    variable_cents: int
    variable_percent: float


class CashFlowPointOut(Schema):
    month: str
    label: str
    income_cents: int
    expense_cents: int
    balance_cents: int
    net_cents: int
    effective_income_cents: int
    effective_expense_cents: int
    effective_net_cents: int
    projected_income_cents: int
    projected_expense_cents: int
    projected_net_cents: int


class BalanceTimelineOut(Schema):
    opening_cents: int
    current_cents: int
    projected_cents: int


class SparklinePointOut(Schema):
    date: date
    label_month_day: str
    label_weekday: str
    balance_cents: int
    delta_cents: int


class BalanceBreakdownOut(Schema):
    year: int
    month: int
    date_reference: DateReference
    include_pending: bool
    include_opening_balance: bool
    accumulate_future_balance: bool
    budget_forecast_mode: BudgetForecastMode

    opening_cents: int
    effective_income_cents: int
    ignored_income_cents: int
    effective_transfers_in_cents: int
    effective_transfers_out_cents: int
    effective_expense_cents: int
    ignored_expense_cents: int
    paid_invoices_cents: int
    current_balance_cents: int

    pending_income_cents: int
    pending_ignored_income_cents: int
    pending_transfers_in_cents: int
    pending_transfers_out_cents: int
    pending_expense_cents: int
    pending_ignored_expense_cents: int
    open_invoices_cents: int
    forecast_budgets_income_cents: int
    forecast_budgets_expense_cents: int
    forecast_budgets_impact_cents: int
    projected_balance_cents: int

    excluded_accounts_balance_cents: int
    excluded_accounts_projected_cents: int


class DashboardKpisOut(Schema):
    accounts_balance: KpiMetricOut
    total_received: KpiMetricOut
    total_spent: KpiMetricOut
    total_invoices: KpiMetricOut


class TransfersSummaryOut(Schema):
    saved_cents: int
    withdrawal_cents: int
    neutral_transfer_cents: int


CardMiniInvoiceStatus = Literal[
    'open',
    'closed',
    'partial',
    'paid',
    'none',
]


class SavingsSummaryOut(Schema):
    income_cents: int
    expense_cents: int
    saved_cents: int
    savings_rate_percent: float
    income_count: int
    expense_count: int


class CardMiniSummaryOut(Schema):
    id: int
    name: str
    brand: str
    institution: str
    icon: str
    color: str
    credit_limit_cents: int
    used_limit_cents: int
    available_limit_cents: int
    invoice_total_cents: int
    invoice_unpaid_cents: int
    invoice_status: CardMiniInvoiceStatus


class DashboardCardsTotalsOut(Schema):
    active_cards_count: int
    total_limit_cents: int
    used_limit_cents: int
    available_limit_cents: int
    utilization_percent: float
    current_month_invoices_cents: int
    unpaid_invoices_cents: int
    cards: list[CardMiniSummaryOut]


CardsTotalsOut = DashboardCardsTotalsOut


class ExpenseInsightsOut(Schema):
    reference_date: date
    is_current_month: bool
    today_cents: int
    yesterday_cents: int
    today_vs_yesterday_percent: float | None
    this_week_cents: int
    previous_week_cents: int
    this_week_vs_previous_percent: float | None
    this_month_cents: int
    previous_month_cents: int
    this_month_vs_previous_percent: float | None
    daily_average_cents: int


class GoalDashboardMiniOut(Schema):
    id: int
    name: str
    icon: str
    color: str
    target_cents: int
    current_cents: int
    remaining_cents: int
    progress_percent: float
    target_date: date | None
    days_remaining: int | None
    ideal_monthly_cents: int | None


class GoalsDashboardSummaryOut(Schema):
    active_count: int
    completed_count: int
    total_target_cents: int
    total_current_cents: int
    overall_progress_percent: float
    top_goals: list[GoalDashboardMiniOut]


class DashboardOut(Schema):
    year: int
    month: int
    balance_timeline: BalanceTimelineOut
    balance_sparkline: list[SparklinePointOut]
    hero_income_cents: int
    hero_expense_cents: int
    balance_config: BalanceConfigOut
    kpis: DashboardKpisOut
    category_ranking: list[CategoryRankItemOut]
    category_ranking_total_cents: int
    budgets: list[BudgetEvaluatedOut]
    today_marker_percent: float | None
    expenses_by_recurrence: RecurrenceBreakdownOut
    accounts: list[AccountSummaryOut]
    accounts_totals: AccountsTotalsOut
    cash_flow: list[CashFlowPointOut]
    transfers_summary: TransfersSummaryOut
    savings_summary: SavingsSummaryOut
    cards_totals: DashboardCardsTotalsOut
    expense_insights: ExpenseInsightsOut
    goals_summary: GoalsDashboardSummaryOut


class AnalyticsOverviewOut(Schema):
    year: int
    month: int
    tab: AnalyticsTab
    total_cents: int
    category_ranking: list[CategoryRankItemOut]
    all_categories: list[CategoryRankItemOut]
    recurrence_breakdown: RecurrenceBreakdownOut
    default_category_id: int | None
    cash_flow: list[CashFlowPointOut]
    transfers_summary: TransfersSummaryOut


class CategoryEvolutionPointOut(Schema):
    label: str
    period: str
    total_cents: int


class CategoryEvolutionOut(Schema):
    category_id: int
    category_name: str
    category_icon: str
    category_color: str
    granularity: EvolutionGranularity
    total_cents: int
    series: list[CategoryEvolutionPointOut]
    subcategories: list[CategoryRankItemOut]


class BalanceProjectionMonthOut(Schema):
    month: str
    year: int
    month_number: int
    label: str
    is_current_month: bool
    income_cents: int
    expense_cents: int
    net_cents: int
    projected_balance_cents: int
    materialized_income_cents: int
    virtual_recurrence_income_cents: int
    budget_income_cents: int
    materialized_expense_cents: int
    virtual_recurrence_expense_cents: int
    card_invoices_cents: int
    budget_expense_cents: int


class BalanceProjectionOut(Schema):
    start_year: int
    start_month: int
    months_count: int
    include_opening_balance: bool
    include_budgets: bool
    budget_forecast_mode: BudgetForecastMode
    opening_balance_cents: int
    actual_opening_balance_cents: int
    ending_balance_cents: int
    lowest_balance_cents: int
    lowest_balance_month: str | None
    highest_balance_cents: int
    highest_balance_month: str | None
    total_income_cents: int
    total_expense_cents: int
    total_net_cents: int
    has_negative_balance: bool
    points: list[BalanceProjectionMonthOut]


class ReportFilterIn(Schema):
    report_type: ReportType = 'expense'
    date_start: date
    date_end: date
    date_reference: DateReference = 'due'
    status: ReportStatusFilter = 'all'
    include_pending: bool = True
    recurrence_types: list[RecurrenceTypeLiteral] = Field(default_factory=list)
    sort_by: ReportSortBy = 'due_asc'
    group_by: ReportGroupBy = 'category'
    chart_type: ReportChartType = 'horizontal_bar'
    category_ids: list[int] = Field(default_factory=list)
    tag_ids: list[int] = Field(default_factory=list)
    account_ids: list[int] = Field(default_factory=list)
    credit_card_ids: list[int] = Field(default_factory=list)
    debit_only: bool = False
    compare_previous_period: bool = False


class ReportGroupItemOut(Schema):
    key: str
    label: str
    icon: str | None
    color: str | None
    total_cents: int
    percent: float
    transaction_count: int
    previous_total_cents: int | None = None
    delta_cents: int | None = None
    delta_percent: float | None = None


class ReportComparisonOut(Schema):
    previous_date_start: date
    previous_date_end: date
    previous_total_cents: int
    delta_cents: int
    delta_percent: float | None = None


class ReportSeriesPointOut(Schema):
    period: str
    income_cents: int
    expense_cents: int
    net_cents: int


class ReportQueryOut(Schema):
    total_cents: int
    total_income_cents: int
    total_expense_cents: int
    saved_cents: int
    withdrawal_cents: int
    groups: list[ReportGroupItemOut]
    series: list[ReportSeriesPointOut]
    transactions: list[TransactionOut]
    comparison: ReportComparisonOut | None = None


class SavedFilterIn(Schema):
    name: str = Field(..., min_length=1, max_length=100)
    report_type: ReportType = 'expense'
    filter_config: ReportFilterIn
    is_favorite: bool = False


class SavedFilterPatchIn(Schema):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    report_type: ReportType | None = None
    filter_config: ReportFilterIn | None = None
    is_favorite: bool | None = None


class SavedFilterOut(Schema):
    id: int
    name: str
    report_type: ReportType
    filter_config: ReportFilterIn
    is_favorite: bool
    created_at: datetime
