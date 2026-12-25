from datetime import date, datetime
from typing import Literal

from ninja import Schema

LoanDirectionLiteral = Literal['lent', 'borrowed']
LoanDirectionFilter = Literal['all', 'lent', 'borrowed']
LoanStatusLiteral = Literal['open', 'paid', 'cancelled']
LoanStatusFilter = Literal['open', 'paid', 'cancelled', 'all']
LoanCetModeLiteral = Literal['monthly', 'annual']


class LoanCreateIn(Schema):
    direction: LoanDirectionLiteral
    counterparty_name: str
    description: str = ''
    principal_cents: int
    cet_mode: LoanCetModeLiteral = 'monthly'
    interest_rate_bps: int | None = None
    total_expected_cents: int | None = None
    start_date: date
    due_date: date | None = None
    installments_count: int = 1
    start_installment: int = 1
    account_id: int | None = None
    category_id: int | None = None
    notes: str = ''


class LoanPatchIn(Schema):
    direction: LoanDirectionLiteral | None = None
    counterparty_name: str | None = None
    description: str | None = None
    principal_cents: int | None = None
    cet_mode: LoanCetModeLiteral | None = None
    interest_rate_bps: int | None = None
    clear_interest_rate: bool = False
    total_expected_cents: int | None = None
    start_date: date | None = None
    due_date: date | None = None
    clear_due_date: bool = False
    installments_count: int | None = None
    start_installment: int | None = None
    account_id: int | None = None
    category_id: int | None = None
    notes: str | None = None


class LoanStatusIn(Schema):
    status: LoanStatusLiteral


class LoanInstallmentToggleIn(Schema):
    payment_date: date | None = None


class LoanPaymentIn(Schema):
    amount_cents: int
    payment_date: date
    notes: str = ''
    create_transaction: bool = False
    account_id: int | None = None
    category_id: int | None = None
    transaction_id: int | None = None


class LoanPaymentOut(Schema):
    id: int
    loan_id: int
    amount_cents: int
    payment_date: date
    notes: str
    transaction_id: int | None
    transaction_description: str | None
    created_at: datetime
    updated_at: datetime


class LoanInstallmentOut(Schema):
    transaction_id: int
    installment_number: int
    installment_total: int
    description: str
    amount_cents: int
    date_due: date
    date_effective: date | None
    is_effective: bool
    is_overdue: bool
    account_id: int | None
    account_name: str | None


class LoanOut(Schema):
    id: int
    direction: LoanDirectionLiteral
    counterparty_name: str
    description: str
    principal_cents: int
    cet_mode: LoanCetModeLiteral
    interest_rate_bps: int | None
    cet_monthly_bps: int | None
    cet_annual_bps: int | None
    total_expected_cents: int
    start_date: date
    due_date: date | None
    final_due_date: date | None
    installments_count: int
    start_installment: int
    generated_installments_count: int
    paid_installments_count: int
    installment_cents: int
    total_interest_cents: int
    account_id: int | None
    account_name: str | None
    category_id: int | None
    category_name: str | None
    category_icon: str | None
    category_color: str | None
    has_materialized_installments: bool
    status: LoanStatusLiteral
    paid_at: datetime | None
    notes: str
    created_at: datetime
    updated_at: datetime
    paid_cents: int
    remaining_cents: int
    progress_percent: float
    payments_count: int
    is_overdue: bool


class LoanDetailOut(LoanOut):
    payments: list[LoanPaymentOut]
    installments: list[LoanInstallmentOut]


class LoansSummaryOut(Schema):
    open_lent_count: int
    open_borrowed_count: int
    paid_count: int
    cancelled_count: int
    total_receivable_cents: int
    total_payable_cents: int
    net_balance_cents: int


class LoansListOut(Schema):
    items: list[LoanOut]
    summary: LoansSummaryOut


class LoanPaymentResultOut(Schema):
    loan: LoanOut
    payment: LoanPaymentOut
