import calendar
import random
from datetime import date, datetime, time, timedelta
from typing import Any

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import Account, AccountType
from apps.budgets.models import (
    Budget,
    BudgetDateReference,
    BudgetLimitHistory,
    BudgetPeriodType,
    BudgetScope,
    BudgetType,
)
from apps.cards.models import (
    CardBrand,
    CardInvoice,
    ClosingMode,
    CreditCard,
    InvoicePayment,
    InvoiceStatus,
)
from apps.cards.services import compute_invoice_dates
from apps.categories.models import Category, CategoryType, Tag
from apps.categories.seed import seed_default_categories_for_profile
from apps.goals.models import Goal, GoalContribution
from apps.loans.models import Loan, LoanPayment
from apps.notes.models import FinancialNote
from apps.profiles.models import Profile
from apps.reports.models import SavedFilter
from apps.transactions.models import (
    RecurrenceException,
    RecurrenceRule,
    RecurrenceType,
    Transaction,
    TransactionTag,
    TransactionType,
)

TAG_SPECS: list[dict[str, str]] = [
    {'name': 'Essencial', 'color': '#2563EB'},
    {'name': 'Trabalho', 'color': '#0EA5E9'},
    {'name': 'Viagem', 'color': '#F59E0B'},
    {'name': 'Casa', 'color': '#10B981'},
]

ACCOUNT_SPECS: list[dict[str, Any]] = [
    {
        'name': 'Nubank',
        'account_type': AccountType.CHECKING,
        'institution': 'nubank',
        'icon': 'landmark',
        'color': '#820AD1',
        'initial_balance_cents': 450000,
        'include_in_balance': True,
        'is_default': True,
    },
    {
        'name': 'Itaú',
        'account_type': AccountType.CHECKING,
        'institution': 'itau',
        'icon': 'landmark',
        'color': '#EC7000',
        'initial_balance_cents': 820000,
        'include_in_balance': True,
        'is_default': False,
    },
    {
        'name': 'Banco Inter',
        'account_type': AccountType.CHECKING,
        'institution': 'inter',
        'icon': 'landmark',
        'color': '#FF7A00',
        'initial_balance_cents': 280000,
        'include_in_balance': True,
        'is_default': False,
    },
    {
        'name': 'Reserva',
        'account_type': AccountType.SAVINGS,
        'institution': 'nubank',
        'icon': 'piggy-bank',
        'color': '#10B981',
        'initial_balance_cents': 1500000,
        'include_in_balance': False,
        'is_default': False,
    },
]

CARD_SPECS: list[dict[str, Any]] = [
    {
        'name': 'Nubank',
        'brand': CardBrand.MASTERCARD,
        'institution': 'nubank',
        'icon': 'credit-card',
        'color': '#820AD1',
        'credit_limit_cents': 1200000,
        'closing_mode': ClosingMode.DAYS_BEFORE_DUE,
        'closing_days_before_due': 7,
        'closing_day': None,
        'due_day': 10,
        'account_name': 'Nubank',
        'is_default': True,
    },
    {
        'name': 'Itaú',
        'brand': CardBrand.VISA,
        'institution': 'itau',
        'icon': 'credit-card',
        'color': '#EC7000',
        'credit_limit_cents': 1800000,
        'closing_mode': ClosingMode.FIXED_DAY,
        'closing_days_before_due': None,
        'closing_day': 5,
        'due_day': 15,
        'account_name': 'Itaú',
        'is_default': False,
    },
    {
        'name': 'Inter',
        'brand': CardBrand.MASTERCARD,
        'institution': 'inter',
        'icon': 'credit-card',
        'color': '#FF7A00',
        'credit_limit_cents': 900000,
        'closing_mode': ClosingMode.DAYS_BEFORE_DUE,
        'closing_days_before_due': 8,
        'closing_day': None,
        'due_day': 20,
        'account_name': 'Banco Inter',
        'is_default': False,
    },
    {
        'name': 'Mercado Pago',
        'brand': CardBrand.VISA,
        'institution': 'mercadopago',
        'icon': 'credit-card',
        'color': '#009EE3',
        'credit_limit_cents': 600000,
        'closing_mode': ClosingMode.FIXED_DAY,
        'closing_days_before_due': None,
        'closing_day': 18,
        'due_day': 25,
        'account_name': 'Nubank',
        'is_default': False,
    },
]

BUDGET_SPECS: list[dict[str, Any]] = [
    {
        'name': 'Orçamento Geral',
        'scope': BudgetScope.GENERAL,
        'category_key': None,
        'limit_cents': 900000,
        'include_in_forecast': True,
    },
    {
        'name': 'Alimentação',
        'scope': BudgetScope.CATEGORY,
        'category_key': ('Alimentação', None),
        'limit_cents': 200000,
        'include_in_forecast': True,
    },
    {
        'name': 'Mercado',
        'scope': BudgetScope.SUBCATEGORY,
        'category_key': ('Mercado', 'Alimentação'),
        'limit_cents': 120000,
        'include_in_forecast': False,
    },
    {
        'name': 'Delivery',
        'scope': BudgetScope.SUBCATEGORY,
        'category_key': ('Delivery', 'Alimentação'),
        'limit_cents': 50000,
        'include_in_forecast': False,
    },
    {
        'name': 'Moradia',
        'scope': BudgetScope.CATEGORY,
        'category_key': ('Moradia', None),
        'limit_cents': 300000,
        'include_in_forecast': True,
    },
    {
        'name': 'Transporte',
        'scope': BudgetScope.CATEGORY,
        'category_key': ('Transporte', None),
        'limit_cents': 90000,
        'include_in_forecast': False,
    },
    {
        'name': 'Saúde',
        'scope': BudgetScope.CATEGORY,
        'category_key': ('Saúde', None),
        'limit_cents': 70000,
        'include_in_forecast': False,
    },
    {
        'name': 'Lazer',
        'scope': BudgetScope.CATEGORY,
        'category_key': ('Lazer', None),
        'limit_cents': 60000,
        'include_in_forecast': False,
    },
]

INCOME_DESCRIPTIONS: list[tuple[str, str, int, int]] = [
    ('Salário mensal', 'Salário', 450000, 950000),
    ('Projeto consultoria', 'Freelance', 80000, 320000),
    ('Dividendos e CDB', 'Investimentos', 15000, 120000),
    ('Reembolso corporativo', 'Outros', 12000, 85000),
]

EXPENSE_DESCRIPTIONS: list[tuple[str, str, str | None, int, int]] = [
    ('Supermercado Assaí', 'Mercado', 'Alimentação', 12000, 65000),
    ('Hortifruti bairro', 'Mercado', 'Alimentação', 4500, 22000),
    ('iFood jantar', 'Delivery', 'Alimentação', 3800, 14500),
    ('Restaurante almoço', 'Restaurante', 'Alimentação', 3200, 18000),
    ('Aluguel apartamento', 'Aluguel', 'Moradia', 180000, 250000),
    ('Conta de energia', 'Energia', 'Moradia', 14000, 38000),
    ('Internet fibra', 'Internet', 'Moradia', 9990, 15990),
    ('Posto Shell combustível', 'Combustível', 'Transporte', 12000, 32000),
    ('Revisão veículo', 'Manutenção', 'Transporte', 25000, 95000),
    ('Farmácia Drogasil', 'Saúde', None, 3500, 24000),
    ('Consulta médica', 'Saúde', None, 18000, 45000),
    ('Cinema e streaming', 'Lazer', None, 2990, 16000),
    ('Curso online', 'Educação', None, 7900, 35000),
    ('Loja vestuário', 'Roupas', None, 8900, 42000),
    ('Presente família', 'Família', None, 6500, 28000),
    ('Despesa diversa', 'Outros', None, 2500, 19000),
]

TRANSFER_DESCRIPTIONS: list[str] = [
    'Aporte reserva de emergência',
    'Resgate reserva',
    'Transferência entre contas',
]


def _date_to_aware_datetime(target_date: date) -> datetime:
    naive = datetime.combine(target_date, time(12, 0, 0))
    return timezone.make_aware(naive, timezone.get_current_timezone())


def _clear_profile_data(profile: Profile) -> None:
    SavedFilter.objects.filter(profile=profile).delete()
    FinancialNote.objects.filter(profile=profile).delete()
    LoanPayment.objects.filter(loan__profile=profile).delete()
    Loan.objects.filter(profile=profile).delete()
    GoalContribution.objects.filter(goal__profile=profile).delete()
    Goal.objects.filter(profile=profile).delete()
    Budget.objects.filter(profile=profile).delete()
    InvoicePayment.objects.filter(
        invoice__credit_card__profile=profile
    ).delete()
    TransactionTag.objects.filter(transaction__profile=profile).delete()
    Transaction.objects.filter(profile=profile).delete()
    RecurrenceException.objects.filter(
        recurrence_rule__profile=profile
    ).delete()
    RecurrenceRule.objects.filter(profile=profile).delete()
    CardInvoice.objects.filter(credit_card__profile=profile).delete()
    CreditCard.objects.filter(profile=profile).delete()
    Account.objects.filter(profile=profile).delete()
    Tag.objects.filter(profile=profile).delete()


def _ensure_profile(profile_name: str) -> Profile:
    has_default = Profile.objects.filter(
        is_default=True,
        is_archived=False,
    ).exists()
    profile, _ = Profile.objects.get_or_create(
        name=profile_name,
        defaults={
            'icon': 'user',
            'color': '#2563EB',
            'is_default': not has_default,
            'is_archived': False,
        },
    )
    if profile.is_archived:
        profile.is_archived = False
        profile.save(update_fields=['is_archived', 'updated_at'])
    return profile


def _ensure_tags(profile: Profile) -> list[Tag]:
    tags: list[Tag] = []
    for spec in TAG_SPECS:
        tag, _ = Tag.objects.get_or_create(
            profile=profile,
            name=spec['name'],
            defaults={'color': spec['color'], 'is_archived': False},
        )
        tags.append(tag)
    return tags


def _ensure_accounts(profile: Profile) -> dict[str, Account]:
    has_default = Account.objects.filter(
        profile=profile,
        is_default=True,
    ).exists()
    accounts: dict[str, Account] = {}
    for spec in ACCOUNT_SPECS:
        is_default = spec['is_default'] and not has_default
        account, created = Account.objects.get_or_create(
            profile=profile,
            name=spec['name'],
            defaults={
                'account_type': spec['account_type'],
                'institution': spec['institution'],
                'icon': spec['icon'],
                'color': spec['color'],
                'initial_balance_cents': spec['initial_balance_cents'],
                'include_in_balance': spec['include_in_balance'],
                'is_default': is_default,
                'is_archived': False,
            },
        )
        if created and is_default:
            has_default = True
        accounts[spec['name']] = account
    return accounts


def _ensure_cards(
    profile: Profile,
    accounts: dict[str, Account],
) -> list[CreditCard]:
    has_default = CreditCard.objects.filter(
        profile=profile,
        is_default=True,
    ).exists()
    cards: list[CreditCard] = []
    for spec in CARD_SPECS:
        is_default = spec['is_default'] and not has_default
        card, created = CreditCard.objects.get_or_create(
            profile=profile,
            name=spec['name'],
            defaults={
                'default_payment_account': accounts[spec['account_name']],
                'brand': spec['brand'],
                'institution': spec['institution'],
                'icon': spec['icon'],
                'color': spec['color'],
                'credit_limit_cents': spec['credit_limit_cents'],
                'closing_mode': spec['closing_mode'],
                'closing_days_before_due': spec['closing_days_before_due'],
                'closing_day': spec['closing_day'],
                'due_day': spec['due_day'],
                'is_default': is_default,
                'is_archived': False,
            },
        )
        if created and is_default:
            has_default = True
        cards.append(card)
    return cards


def _ensure_invoices(
    cards: list[CreditCard],
    target_year: int,
    today: date,
) -> dict[tuple[int, int], CardInvoice]:
    card_ids = [card.id for card in cards]
    existing = {
        (inv.credit_card_id, inv.reference_month): inv
        for inv in CardInvoice.objects.filter(
            credit_card_id__in=card_ids,
            reference_year=target_year,
        )
    }

    to_create: list[CardInvoice] = []
    for card in cards:
        for month in range(1, 13):
            if (card.id, month) in existing:
                continue
            closing_date, due_date = compute_invoice_dates(
                card,
                target_year,
                month,
            )
            if today >= closing_date:
                status = InvoiceStatus.CLOSED
                closed_at = _date_to_aware_datetime(closing_date)
            else:
                status = InvoiceStatus.OPEN
                closed_at = None
            to_create.append(
                CardInvoice(
                    credit_card=card,
                    reference_year=target_year,
                    reference_month=month,
                    closing_date=closing_date,
                    due_date=due_date,
                    status=status,
                    carryover_credit_cents=0,
                    manually_reopened=False,
                    closed_at=closed_at,
                    paid_at=None,
                )
            )

    if to_create:
        CardInvoice.objects.bulk_create(to_create, ignore_conflicts=True)

    return {
        (inv.credit_card_id, inv.reference_month): inv
        for inv in CardInvoice.objects.filter(
            credit_card_id__in=card_ids,
            reference_year=target_year,
        )
    }


def _ensure_budgets(
    profile: Profile,
    categories_by_key: dict[tuple[str, str, str | None], Category],
    target_year: int,
) -> list[Budget]:
    start_month = f'{target_year:04d}-01'
    budgets: list[Budget] = []

    for spec in BUDGET_SPECS:
        category: Category | None = None
        if spec['category_key'] is not None:
            cat_name, parent_name = spec['category_key']
            category = categories_by_key.get(
                (CategoryType.EXPENSE, cat_name, parent_name)
            )

        budget = Budget.objects.filter(
            profile=profile,
            name=spec['name'],
            scope=spec['scope'],
        ).first()
        if budget is None:
            budget = Budget.objects.create(
                profile=profile,
                name=spec['name'],
                budget_type=BudgetType.EXPENSE,
                scope=spec['scope'],
                category=category,
                period_type=BudgetPeriodType.MONTHLY,
                start_month=start_month,
                date_reference=BudgetDateReference.DUE,
                alert_threshold_percent=80,
                include_in_forecast=spec['include_in_forecast'],
                is_archived=False,
            )

        BudgetLimitHistory.objects.get_or_create(
            budget=budget,
            effective_from_month=start_month,
            defaults={'limit_cents': spec['limit_cents']},
        )
        budgets.append(budget)

    return budgets


def _build_category_index(
    profile_id: int,
) -> dict[tuple[str, str, str | None], Category]:
    categories = Category.objects.select_related('parent').filter(
        profile_id=profile_id
    )
    index: dict[tuple[str, str, str | None], Category] = {}
    for cat in categories:
        parent_name = cat.parent.name if cat.parent is not None else None
        index[(cat.type, cat.name, parent_name)] = cat
    return index


def _seed_transactions(
    profile: Profile,
    count: int,
    target_year: int,
    accounts: dict[str, Account],
    cards: list[CreditCard],
    invoices: dict[tuple[int, int], CardInvoice],
    tags: list[Tag],
    categories_by_key: dict[tuple[str, str, str | None], Category],
) -> tuple[int, int]:
    if count <= 0:
        return 0, 0

    rng = random.Random(42)
    checking_accounts = [
        accounts['Nubank'],
        accounts['Itaú'],
        accounts['Banco Inter'],
    ]
    reserve_account = accounts['Reserva']

    income_pool = [
        (
            desc,
            categories_by_key[(CategoryType.INCOME, cat_name, None)],
            low,
            high,
        )
        for desc, cat_name, low, high in INCOME_DESCRIPTIONS
        if (CategoryType.INCOME, cat_name, None) in categories_by_key
    ]
    expense_pool = [
        (
            desc,
            categories_by_key[(CategoryType.EXPENSE, cat_name, parent_name)],
            low,
            high,
        )
        for desc, cat_name, parent_name, low, high in EXPENSE_DESCRIPTIONS
        if (CategoryType.EXPENSE, cat_name, parent_name) in categories_by_key
    ]

    paid_invoice_keys: set[tuple[int, int]] = set()
    if count >= 48:
        for card in cards:
            for m in (1, 2, 3):
                paid_invoice_keys.add((card.id, m))

    tx_target_count = count - len(paid_invoice_keys)
    transactions_to_create: list[Transaction] = []
    invoice_expense_totals: dict[tuple[int, int], int] = {}

    for idx in range(tx_target_count):
        month = (idx % 12) + 1
        last_day = calendar.monthrange(target_year, month)[1]
        day = rng.randint(1, last_day)
        base_date = date(target_year, month, day)
        bucket = idx % 20

        if bucket < 3:
            # ~15% Income
            desc, cat, low, high = rng.choice(income_pool)
            amount_cents = rng.randint(low, high)
            acc = rng.choice(checking_accounts)
            is_eff = month <= 5 or (idx % 5 != 0)
            tx = Transaction(
                profile=profile,
                type=TransactionType.INCOME,
                description=f'{desc} #{idx + 1}',
                amount_cents=amount_cents,
                date_transaction=base_date,
                date_due=base_date,
                date_effective=base_date if is_eff else None,
                is_effective=is_eff,
                account=acc,
                category=cat,
                recurrence_type=(
                    RecurrenceType.FIXED
                    if cat.name == 'Salário'
                    else RecurrenceType.VARIABLE
                ),
            )
        elif bucket < 5:
            # ~10% Transfers (saved, withdrawal, neutral)
            transfer_kind = idx % 3
            if transfer_kind == 0:
                src = rng.choice(checking_accounts)
                dst = reserve_account
                desc = TRANSFER_DESCRIPTIONS[0]
            elif transfer_kind == 1:
                src = reserve_account
                dst = rng.choice(checking_accounts)
                desc = TRANSFER_DESCRIPTIONS[1]
            else:
                src = checking_accounts[0]
                dst = checking_accounts[1]
                desc = TRANSFER_DESCRIPTIONS[2]

            amount_cents = rng.randint(20000, 150000)
            is_eff = month <= 5 or (idx % 4 != 0)
            tx = Transaction(
                profile=profile,
                type=TransactionType.TRANSFER,
                description=f'{desc} #{idx + 1}',
                amount_cents=amount_cents,
                date_transaction=base_date,
                date_due=base_date,
                date_effective=base_date if is_eff else None,
                is_effective=is_eff,
                account=src,
                destination_account=dst,
                recurrence_type=RecurrenceType.VARIABLE,
            )
        elif bucket < 11:
            # ~30% Credit card expenses
            card = cards[idx % len(cards)]
            inv = invoices[(card.id, month)]
            desc, cat, low, high = rng.choice(expense_pool)
            amount_cents = rng.randint(low, high)
            purchase_date = inv.closing_date - timedelta(
                days=rng.randint(1, 20)
            )
            is_paid_inv = (card.id, month) in paid_invoice_keys
            rec_pick = idx % 5
            if rec_pick == 0:
                rec_type = RecurrenceType.INSTALLMENT
                inst_total = rng.choice((2, 3, 6, 10, 12))
                inst_num = rng.randint(1, inst_total)
            elif rec_pick == 1:
                rec_type = RecurrenceType.FIXED
                inst_total = None
                inst_num = None
            else:
                rec_type = RecurrenceType.VARIABLE
                inst_total = None
                inst_num = None

            tx = Transaction(
                profile=profile,
                type=TransactionType.EXPENSE,
                description=f'{desc} #{idx + 1}',
                amount_cents=amount_cents,
                date_transaction=purchase_date,
                date_due=inv.due_date,
                date_effective=inv.due_date if is_paid_inv else None,
                is_effective=is_paid_inv,
                credit_card=card,
                invoice=inv,
                category=cat,
                recurrence_type=rec_type,
                installment_number=inst_num,
                installment_total=inst_total,
            )
            invoice_expense_totals[(card.id, month)] = (
                invoice_expense_totals.get((card.id, month), 0) + amount_cents
            )
        else:
            # ~45% Account expenses
            desc, cat, low, high = rng.choice(expense_pool)
            amount_cents = rng.randint(low, high)
            acc = rng.choice(checking_accounts)
            is_eff = month <= 5 or (idx % 5 != 0)
            rec_type = (
                RecurrenceType.FIXED
                if cat.name in ('Aluguel', 'Energia', 'Internet')
                else RecurrenceType.VARIABLE
            )
            tx = Transaction(
                profile=profile,
                type=TransactionType.EXPENSE,
                description=f'{desc} #{idx + 1}',
                amount_cents=amount_cents,
                date_transaction=base_date,
                date_due=base_date,
                date_effective=base_date if is_eff else None,
                is_effective=is_eff,
                account=acc,
                category=cat,
                recurrence_type=rec_type,
            )

        transactions_to_create.append(tx)

    # Create invoice payment transactions for paid historical invoices
    payment_txs: list[Transaction] = []
    payment_invoice_meta: list[tuple[CardInvoice, Account, int]] = []
    cards_by_id = {card.id: card for card in cards}

    for card_id, month in sorted(paid_invoice_keys):
        inv = invoices[(card_id, month)]
        card = cards_by_id[card_id]
        pay_amount = invoice_expense_totals.get((card_id, month), 0)
        if pay_amount <= 0:
            # Guarantee non-zero payment if card had no expense in that month
            pay_amount = 50000
            filler_cat = expense_pool[0][1]
            transactions_to_create.pop()
            transactions_to_create.append(
                Transaction(
                    profile=profile,
                    type=TransactionType.EXPENSE,
                    description=f'Compra fatura {card.name} {month:02d}',
                    amount_cents=pay_amount,
                    date_transaction=inv.closing_date - timedelta(days=3),
                    date_due=inv.due_date,
                    date_effective=inv.due_date,
                    is_effective=True,
                    credit_card=card,
                    invoice=inv,
                    category=filler_cat,
                    recurrence_type=RecurrenceType.VARIABLE,
                )
            )
        payment_txs.append(
            Transaction(
                profile=profile,
                type=TransactionType.INVOICE_PAYMENT,
                description=(
                    f'Pagamento fatura {card.name} {month:02d}/{target_year}'
                ),
                amount_cents=pay_amount,
                date_transaction=inv.due_date,
                date_due=inv.due_date,
                date_effective=inv.due_date,
                is_effective=True,
                account=card.default_payment_account,
                invoice=inv,
                recurrence_type=RecurrenceType.VARIABLE,
            )
        )
        payment_invoice_meta.append(
            (inv, card.default_payment_account, pay_amount)
        )

    created_txs = Transaction.objects.bulk_create(
        transactions_to_create,
        batch_size=1000,
    )
    created_payment_txs = (
        Transaction.objects.bulk_create(payment_txs, batch_size=500)
        if payment_txs
        else []
    )

    if created_payment_txs:
        payments_to_create: list[InvoicePayment] = []
        invoices_to_update: list[CardInvoice] = []
        now = timezone.now()
        for pay_tx, (inv, pay_acc, pay_amount) in zip(
            created_payment_txs,
            payment_invoice_meta,
            strict=True,
        ):
            payments_to_create.append(
                InvoicePayment(
                    invoice=inv,
                    account=pay_acc,
                    transaction=pay_tx,
                    amount_cents=pay_amount,
                    payment_date=inv.due_date,
                )
            )
            inv.status = InvoiceStatus.PAID
            inv.closed_at = inv.closed_at or _date_to_aware_datetime(
                inv.closing_date
            )
            inv.paid_at = _date_to_aware_datetime(inv.due_date)
            inv.updated_at = now
            invoices_to_update.append(inv)

        InvoicePayment.objects.bulk_create(payments_to_create, batch_size=500)
        CardInvoice.objects.bulk_update(
            invoices_to_update,
            ['status', 'closed_at', 'paid_at', 'updated_at'],
        )

    tag_links: list[TransactionTag] = []
    if tags:
        for idx, tx in enumerate(created_txs):
            if idx % 5 in (0, 1):
                tag_links.append(
                    TransactionTag(
                        transaction_id=tx.id,
                        tag_id=tags[idx % len(tags)].id,
                    )
                )
                if idx % 10 == 0:
                    tag_links.append(
                        TransactionTag(
                            transaction_id=tx.id,
                            tag_id=tags[(idx + 1) % len(tags)].id,
                        )
                    )
        if tag_links:
            TransactionTag.objects.bulk_create(
                tag_links,
                batch_size=2000,
                ignore_conflicts=True,
            )

    total_created = len(created_txs) + len(created_payment_txs)
    return total_created, len(tag_links)


class Command(BaseCommand):
    help = (
        'Popula dados de demonstração realistas de forma idempotente '
        '(contas, cartões, faturas, tags, orçamentos e lançamentos).'
    )

    def add_arguments(self, parser) -> None:
        parser.add_argument(
            '--count',
            type=int,
            default=500,
            help='Quantidade de lançamentos a gerar (padrão: 500).',
        )
        parser.add_argument(
            '--profile',
            type=str,
            default='Pessoal',
            help='Nome do perfil alvo (padrão: "Pessoal").',
        )
        parser.add_argument(
            '--clear',
            action='store_true',
            help='Limpa dados existentes do perfil antes de popular.',
        )
        parser.add_argument(
            '--year',
            type=int,
            default=None,
            help='Ano-base de 12 meses para faturas e lançamentos.',
        )

    def handle(self, *args: Any, **options: Any) -> None:
        count: int = options['count']
        if count < 0:
            raise CommandError('--count deve ser maior ou igual a zero.')

        profile_name = str(options['profile']).strip()
        if not profile_name:
            raise CommandError('--profile não pode ser vazio.')

        today = timezone.localdate()
        target_year = options['year'] or today.year
        if not (2000 <= target_year <= 2100):
            raise CommandError('--year deve estar entre 2000 e 2100.')

        clear: bool = bool(options['clear'])

        with transaction.atomic():
            profile = _ensure_profile(profile_name)
            if clear:
                _clear_profile_data(profile)

            seed_default_categories_for_profile(profile.id)
            categories_by_key = _build_category_index(profile.id)
            tags = _ensure_tags(profile)
            accounts = _ensure_accounts(profile)
            cards = _ensure_cards(profile, accounts)
            invoices = _ensure_invoices(cards, target_year, today)
            budgets = _ensure_budgets(profile, categories_by_key, target_year)

            already_populated = Transaction.objects.filter(
                profile=profile
            ).exists()
            if already_populated and not clear:
                tx_created = 0
                tags_linked = 0
            else:
                tx_created, tags_linked = _seed_transactions(
                    profile=profile,
                    count=count,
                    target_year=target_year,
                    accounts=accounts,
                    cards=cards,
                    invoices=invoices,
                    tags=tags,
                    categories_by_key=categories_by_key,
                )

        total_tx = Transaction.objects.filter(profile=profile).count()
        self.stdout.write(
            self.style.SUCCESS(
                f'Seed concluído para perfil "{profile.name}" '
                f'(ano={target_year}): '
                f'{len(accounts)} contas, {len(cards)} cartões, '
                f'{len(invoices)} faturas, {len(budgets)} orçamentos, '
                f'{len(tags)} tags, {tx_created} lançamentos criados '
                f'(total={total_tx}, {tags_linked} vínculos de tags).'
            )
        )
