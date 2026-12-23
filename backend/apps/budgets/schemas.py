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
    limit_cents: int
    date_reference: DateReferenceLiteral = 'due'
    alert_threshold_percent: int = 80
    include_in_forecast: bool = False
    tag_ids: list[int] = []
    credit_card_ids: list[int] = []


class BudgetPatchIn(Schema):
    name: str | None = None
    limit_cents: int | None = None
    effective_from_month: str | None = None
    date_reference: DateReferenceLiteral | None = None
    alert_threshold_percent: int | None = None
    include_in_forecast: bool | None = None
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
    period_type: BudgetPeriodTypeLiteral
    date_reference: DateReferenceLiteral
    alert_threshold_percent: int
    include_in_forecast: bool
    tag_ids: list[int]
    credit_card_ids: list[int]
    limit_cents: int
    spent_effective_cents: int
    spent_total_cents: int
    current_balance_cents: int
    projected_balance_cents: int
    utilization_percent: float
    alert_status: BudgetAlertStatusLiteral


class BudgetsListOut(Schema):
    items: list[BudgetEvaluatedOut]
    today_marker_percent: float | None
