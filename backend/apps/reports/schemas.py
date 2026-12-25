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
    label: str
    income_cents: int
    expense_cents: int
    balance_cents: int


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


class ReportGroupItemOut(Schema):
    key: str
    label: str
    icon: str | None
    color: str | None
    total_cents: int
    percent: float
    transaction_count: int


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
