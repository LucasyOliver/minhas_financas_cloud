from datetime import date
from typing import Literal

from ninja import Schema

BudgetTypeLiteral = Literal['expense', 'income']
BudgetScopeLiteral = Literal['general', 'category', 'subcategory']
BudgetPeriodTypeLiteral = Literal['monthly', 'custom']
DateReferenceLiteral = Literal['transaction', 'due', 'effective']
BudgetAlertStatusLiteral = Literal['ok', 'warning', 'exceeded']


class BudgetIn(Schema):
    name: str
    budget_type: BudgetTypeLiteral = 'expense'
    scope: BudgetScopeLiteral
    category_id: int | None = None
    period_type: BudgetPeriodTypeLiteral = 'monthly'
    start_month: str | None = None
    custom_start_date: date | None = None
    custom_end_date: date | None = None
    limit_cents: int | None = None
    date_reference: DateReferenceLiteral = 'due'
    alert_threshold_percent: int = 80
    include_in_forecast: bool = False
    color: str = ''
    icon: str = ''
    alert_enabled: bool = True
    show_on_dashboard: bool = True
    is_percentage_of_income: bool = False
    percentage_of_income_bps: int | None = None
    include_ignored_transactions: bool = False
    ignore_in_breakdown: bool = False
    tag_ids: list[int] = []
    credit_card_ids: list[int] = []


class BudgetPatchIn(Schema):
    name: str | None = None
    limit_cents: int | None = None
    effective_from_month: str | None = None
    date_reference: DateReferenceLiteral | None = None
    alert_threshold_percent: int | None = None
    include_in_forecast: bool | None = None
    color: str | None = None
    icon: str | None = None
    alert_enabled: bool | None = None
    show_on_dashboard: bool | None = None
    is_percentage_of_income: bool | None = None
    percentage_of_income_bps: int | None = None
    include_ignored_transactions: bool | None = None
    ignore_in_breakdown: bool | None = None
    tag_ids: list[int] | None = None
    credit_card_ids: list[int] | None = None


class BudgetArchiveIn(Schema):
    archived_from_month: str | None = None


class BudgetEvaluatedOut(Schema):
    id: int
    name: str
    budget_type: BudgetTypeLiteral
    scope: BudgetScopeLiteral
    category_id: int | None
    category_icon: str | None
    category_color: str | None
    color: str
    icon: str
    effective_color: str
    effective_icon: str
    period_type: BudgetPeriodTypeLiteral
    start_month: str | None
    custom_start_date: date | None
    custom_end_date: date | None
    date_reference: DateReferenceLiteral
    alert_threshold_percent: int
    alert_enabled: bool
    alert_triggered: bool
    include_in_forecast: bool
    show_on_dashboard: bool
    is_percentage_of_income: bool
    percentage_of_income_bps: int | None
    income_base_cents: int | None = None
    include_ignored_transactions: bool
    ignore_in_breakdown: bool
    is_archived: bool
    archived_from_month: str | None
    tag_ids: list[int]
    credit_card_ids: list[int]
    limit_cents: int
    spent_effective_cents: int
    spent_total_cents: int
    current_balance_cents: int
    projected_balance_cents: int
    utilization_percent: float
    alert_status: BudgetAlertStatusLiteral


BudgetCreateIn = BudgetIn
BudgetOut = BudgetEvaluatedOut


class BudgetsListOut(Schema):
    items: list[BudgetEvaluatedOut]
    today_marker_percent: float | None
