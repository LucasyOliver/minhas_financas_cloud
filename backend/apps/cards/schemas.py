from datetime import date
from typing import Literal

from ninja import Schema

from apps.transactions.schemas import TransactionOut

CardBrandLiteral = Literal[
    'mastercard',
    'visa',
    'elo',
    'amex',
    'hipercard',
    'other',
]
ClosingModeLiteral = Literal['days_before_due', 'fixed_day']
InvoiceStatusLiteral = Literal['open', 'closed', 'partially_paid', 'paid']


class CreditCardIn(Schema):
    name: str
    brand: CardBrandLiteral = 'mastercard'
    institution: str | None = None
    icon: str = 'credit-card'
    color: str = '#7C3AED'
    credit_limit_cents: int
    default_payment_account_id: int
    closing_mode: ClosingModeLiteral = 'days_before_due'
    closing_days_before_due: int | None = 7
    closing_day: int | None = None
    due_day: int
    is_default: bool = False


class CreditCardPatchIn(Schema):
    name: str | None = None
    brand: CardBrandLiteral | None = None
    institution: str | None = None
    icon: str | None = None
    color: str | None = None
    credit_limit_cents: int | None = None
    default_payment_account_id: int | None = None
    closing_mode: ClosingModeLiteral | None = None
    closing_days_before_due: int | None = None
    closing_day: int | None = None
    due_day: int | None = None
    is_default: bool | None = None


class InvoiceSummaryOut(Schema):
    id: int | None
    reference_year: int
    reference_month: int
    closing_date: date
    due_date: date
    status: InvoiceStatusLiteral
    gross_cents: int
    refunds_cents: int
    carryover_credit_cents: int
    net_due_cents: int
    paid_cents: int
    remaining_cents: int


class CardOverviewOut(Schema):
    id: int
    name: str
    brand: CardBrandLiteral
    institution: str | None
    icon: str
    color: str
    credit_limit_cents: int
    open_amount_cents: int
    available_limit_cents: int
    current_invoice_open_cents: int
    other_invoices_open_cents: int
    default_payment_account_id: int
    default_payment_account_name: str
    closing_mode: ClosingModeLiteral
    closing_days_before_due: int | None
    closing_day: int | None
    due_day: int
    is_default: bool
    is_archived: bool
    invoice: InvoiceSummaryOut


class CardsTotalsOut(Schema):
    total_available_limit_cents: int
    total_month_expenses_cents: int
    total_invoices_cents: int


class CardsListOut(Schema):
    items: list[CardOverviewOut]
    totals: CardsTotalsOut


class InvoicePaymentIn(Schema):
    account_id: int
    amount_cents: int
    payment_date: date
    notes: str | None = None


class InvoicePaymentOut(Schema):
    id: int
    account_id: int
    account_name: str
    transaction_id: int
    amount_cents: int
    payment_date: date
    notes: str | None


class InvoiceDetailOut(Schema):
    card_id: int
    card_name: str
    card_color: str
    summary: InvoiceSummaryOut
    transactions: list[TransactionOut]
    payments: list[InvoicePaymentOut]
