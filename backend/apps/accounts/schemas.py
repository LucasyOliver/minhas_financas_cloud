from datetime import date
from typing import Literal

from ninja import Schema
from pydantic import Field

AccountTypeLiteral = Literal[
    'checking',
    'savings',
    'wallet',
    'investment',
    'other',
]


class AccountIn(Schema):
    name: str = Field(..., min_length=1, max_length=100)
    account_type: AccountTypeLiteral = 'checking'
    institution: str | None = Field(default=None, max_length=40)
    icon: str = Field(default='landmark', min_length=1, max_length=40)
    color: str = Field(default='#2563EB', min_length=1, max_length=20)
    initial_balance_cents: int = 0
    include_in_balance: bool = True
    is_default: bool = False


class AccountPatchIn(Schema):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    account_type: AccountTypeLiteral | None = None
    institution: str | None = Field(default=None, max_length=40)
    icon: str | None = Field(default=None, min_length=1, max_length=40)
    color: str | None = Field(default=None, min_length=1, max_length=20)
    initial_balance_cents: int | None = None
    include_in_balance: bool | None = None
    is_default: bool | None = None


class AccountSummaryOut(Schema):
    id: int
    name: str
    account_type: AccountTypeLiteral
    institution: str | None
    icon: str
    color: str
    initial_balance_cents: int
    include_in_balance: bool
    is_default: bool
    is_archived: bool
    display_order: int = 0
    opening_balance_cents: int
    income_cents: int
    expense_cents: int
    transfer_in_cents: int
    transfer_out_cents: int
    current_balance_cents: int
    projected_balance_cents: int


class AccountsTotalsOut(Schema):
    income_effective_cents: int
    expense_effective_cents: int
    current_balance_cents: int
    projected_balance_cents: int
    all_accounts_balance_cents: int


class AccountsListOut(Schema):
    items: list[AccountSummaryOut]
    totals: AccountsTotalsOut


class AdjustBalanceIn(Schema):
    target_balance_cents: int
    date: date
    description: str = Field(default='Ajuste de saldo', max_length=200)
    category_id: int | None = None


class AccountReorderIn(Schema):
    account_ids: list[int] = Field(..., min_length=1)
