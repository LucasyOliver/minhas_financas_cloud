from datetime import date, datetime
from typing import Literal

from ninja import Schema

GoalStatusLiteral = Literal['active', 'completed', 'archived']
GoalStatusFilter = Literal['active', 'completed', 'archived', 'all']
GoalSortBy = Literal[
    'target_date',
    'progress',
    'target_cents',
    'name',
    'recent',
]
GoalContributionKind = Literal['deposit', 'withdrawal']


class GoalCreateIn(Schema):
    name: str
    target_cents: int
    initial_cents: int = 0
    target_date: date | None = None
    icon: str = 'target'
    color: str = '#DF9A26'
    linked_account_id: int | None = None
    notes: str = ''


class GoalPatchIn(Schema):
    name: str | None = None
    icon: str | None = None
    color: str | None = None
    target_cents: int | None = None
    initial_cents: int | None = None
    target_date: date | None = None
    clear_target_date: bool = False
    linked_account_id: int | None = None
    clear_linked_account: bool = False
    notes: str | None = None


class GoalStatusIn(Schema):
    status: GoalStatusLiteral


class GoalContributionIn(Schema):
    kind: GoalContributionKind = 'deposit'
    amount_cents: int
    contribution_date: date
    notes: str = ''
    create_transaction: bool = False
    account_id: int | None = None
    destination_account_id: int | None = None
    category_id: int | None = None


class GoalContributionOut(Schema):
    id: int
    goal_id: int
    kind: GoalContributionKind
    amount_cents: int
    contribution_date: date
    notes: str
    transaction_id: int | None
    transaction_description: str | None
    created_at: datetime
    updated_at: datetime


class GoalOut(Schema):
    id: int
    name: str
    icon: str
    color: str
    target_cents: int
    initial_cents: int
    target_date: date | None
    status: GoalStatusLiteral
    completed_at: datetime | None
    notes: str
    linked_account_id: int | None
    linked_account_name: str | None
    created_at: datetime
    updated_at: datetime
    contributions_total_cents: int
    current_cents: int
    remaining_cents: int
    progress_percent: float
    days_remaining: int | None
    ideal_monthly_cents: int | None
    contributions_count: int


class GoalDetailOut(GoalOut):
    contributions: list[GoalContributionOut]


class GoalsSummaryOut(Schema):
    active_count: int
    completed_count: int
    archived_count: int
    total_target_cents: int
    total_current_cents: int
    total_remaining_cents: int
    overall_progress_percent: float


class GoalsListOut(Schema):
    items: list[GoalOut]
    summary: GoalsSummaryOut


class GoalContributionResultOut(Schema):
    goal: GoalOut
    contribution: GoalContributionOut
