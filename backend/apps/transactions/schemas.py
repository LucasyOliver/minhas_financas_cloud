from datetime import date, datetime
from typing import Literal

from ninja import Schema
from pydantic import Field

from apps.categories.schemas import TagOut

TxType = Literal['income', 'expense', 'transfer', 'invoice_payment']
CreateTxType = Literal['income', 'expense', 'transfer']
RecurrenceTypeLiteral = Literal['variable', 'fixed', 'installment']
RecurrenceFrequencyLiteral = Literal[
    'daily',
    'weekly',
    'biweekly',
    'monthly',
    'yearly',
]
RecurrenceScope = Literal['only_this', 'this_and_future', 'all']
DateReference = Literal['transaction', 'due', 'effective']
TransactionStatusFilter = Literal['all', 'effective', 'pending']
TransactionSortBy = Literal[
    'date_due_asc',
    'date_due_desc',
    'date_transaction_desc',
    'amount_desc',
    'amount_asc',
]


class RecurrenceConfigIn(Schema):
    frequency: RecurrenceFrequencyLiteral = 'monthly'
    interval_count: int = 1
    end_date: date | None = None
    total_installments: int | None = None
    start_installment: int = 1
    amount_mode: Literal['per_installment', 'total_divided'] = (
        'per_installment'
    )


class TransactionCreateIn(Schema):
    type: CreateTxType
    description: str
    amount_cents: int
    date_transaction: date
    date_due: date | None = None
    date_effective: date | None = None
    is_effective: bool = False
    account_id: int | None = None
    destination_account_id: int | None = None
    credit_card_id: int | None = None
    category_id: int | None = None
    tag_ids: list[int] = Field(default_factory=list)
    recurrence_type: RecurrenceTypeLiteral = 'variable'
    recurrence: RecurrenceConfigIn | None = None
    ignore_in_totals: bool = False
    notes: str | None = None


class TransactionPatchIn(Schema):
    description: str | None = None
    amount_cents: int | None = None
    date_transaction: date | None = None
    date_due: date | None = None
    date_effective: date | None = None
    is_effective: bool | None = None
    account_id: int | None = None
    destination_account_id: int | None = None
    credit_card_id: int | None = None
    category_id: int | None = None
    tag_ids: list[int] | None = None
    ignore_in_totals: bool | None = None
    notes: str | None = None


class TransactionOut(Schema):
    id: int
    type: TxType
    description: str
    amount_cents: int
    date_transaction: date
    date_due: date
    date_effective: date | None
    is_effective: bool
    ignore_in_totals: bool = False
    account_id: int | None
    account_name: str | None
    destination_account_id: int | None
    destination_account_name: str | None
    credit_card_id: int | None = None
    credit_card_name: str | None = None
    invoice_id: int | None = None
    category_id: int | None
    category_name: str | None
    category_color: str | None
    category_icon: str | None
    parent_category_name: str | None
    recurrence_type: RecurrenceTypeLiteral
    recurrence_rule_id: int | None
    installment_number: int | None
    installment_total: int | None
    is_recurrence_override: bool
    tags: list[TagOut]
    notes: str | None
    has_attachment: bool
    attachment_filename: str | None
    created_at: datetime


class TransactionListSummaryOut(Schema):
    income_effective_cents: int
    income_pending_cents: int
    expense_effective_cents: int
    expense_pending_cents: int
    net_effective_cents: int
    net_projected_cents: int


class TransactionListOut(Schema):
    items: list[TransactionOut]
    total: int
    page: int
    page_size: int
    summary: TransactionListSummaryOut


class ToggleEffectiveIn(Schema):
    is_effective: bool
    date_effective: date | None = None


class BatchEffectiveIn(Schema):
    transaction_ids: list[int]
    is_effective: bool
    date_effective: date | None = None


class TransactionBatchUpdateIn(Schema):
    transaction_ids: list[int] = Field(..., min_length=1)
    category_id: int | None = None
    clear_category: bool = False
    add_tag_ids: list[int] | None = None
    ignore_in_totals: bool | None = None


class TransactionBatchDeleteIn(Schema):
    transaction_ids: list[int] = Field(..., min_length=1)


class TransactionBatchResultOut(Schema):
    affected_count: int
    transaction_ids: list[int]
