import calendar
from dataclasses import dataclass
from datetime import date, datetime

from core.exceptions import DomainError
from django.db import transaction
from django.db.models import BigIntegerField, Count, Q, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.accounts.models import Account
from apps.categories.models import Category
from apps.loans.models import (
    Loan,
    LoanCetMode,
    LoanDirection,
    LoanPayment,
    LoanStatus,
)
from apps.loans.schemas import (
    LoanCreateIn,
    LoanDetailOut,
    LoanDirectionFilter,
    LoanInstallmentOut,
    LoanInstallmentToggleIn,
    LoanOut,
    LoanPatchIn,
    LoanPaymentIn,
    LoanPaymentOut,
    LoanPaymentResultOut,
    LoansListOut,
    LoansSummaryOut,
    LoanStatusFilter,
    LoanStatusIn,
)
from apps.transactions.attachments import delete_attachment_file
from apps.transactions.models import (
    RecurrenceFrequency,
    RecurrenceKind,
    RecurrenceRule,
    RecurrenceRuleTransactionType,
    RecurrenceType,
    Transaction,
    TransactionType,
)

VALID_DIRECTIONS = frozenset({LoanDirection.LENT, LoanDirection.BORROWED})
VALID_STATUSES = frozenset(
    {LoanStatus.OPEN, LoanStatus.PAID, LoanStatus.CANCELLED}
)
VALID_CET_MODES = frozenset({LoanCetMode.MONTHLY, LoanCetMode.ANNUAL})
_STATUS_SORT_ORDER = {
    LoanStatus.OPEN: 0,
    LoanStatus.PAID: 1,
    LoanStatus.CANCELLED: 2,
}

LOAN_SPECIAL_CATEGORY_NAME = 'Empréstimos'
LOAN_SPECIAL_CATEGORY_ICON = '🤝'
LOAN_SPECIAL_CATEGORY_COLOR = '#0E7490'


@dataclass(frozen=True)
class LoanScheduleResult:
    cet_monthly_bps: int | None
    cet_annual_bps: int | None
    installment_cents: int
    total_expected_cents: int
    total_interest_cents: int
    installment_amounts: tuple[int, ...]


def add_months_clamped(base_date: date, months_delta: int) -> date:
    if months_delta == 0:
        return base_date
    total_months = (base_date.year * 12 + (base_date.month - 1)) + months_delta
    year = total_months // 12
    month = (total_months % 12) + 1
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, min(base_date.day, last_day))


def _distribute_cents(total_cents: int, count: int) -> tuple[int, ...]:
    base = total_cents // count
    remainder = total_cents % count
    return tuple(base + (1 if idx < remainder else 0) for idx in range(count))


def _compute_prior_paid_cents(
    total_expected_cents: int,
    installments_count: int,
    start_installment: int,
) -> int:
    prior_count = max(0, start_installment - 1)
    if prior_count == 0 or installments_count <= 0:
        return 0
    base = total_expected_cents // installments_count
    remainder = total_expected_cents % installments_count
    return prior_count * base + min(prior_count, remainder)


def _direction_to_tx_type(direction: str) -> str:
    if direction == LoanDirection.LENT:
        return TransactionType.INCOME
    return TransactionType.EXPENSE


def _direction_to_rule_tx_type(direction: str) -> str:
    if direction == LoanDirection.LENT:
        return RecurrenceRuleTransactionType.INCOME
    return RecurrenceRuleTransactionType.EXPENSE


def _build_installment_description(
    counterparty_name: str,
    description: str,
) -> str:
    if description:
        return f'{counterparty_name} — {description}'[:200]
    return f'Empréstimo · {counterparty_name}'[:200]


def _get_or_create_loan_category(
    profile_id: int,
    tx_type: str,
) -> Category:
    category = Category.objects.filter(
        profile_id=profile_id,
        parent__isnull=True,
        type=tx_type,
        name=LOAN_SPECIAL_CATEGORY_NAME,
    ).first()
    if category is None:
        category, _ = Category.objects.get_or_create(
            profile_id=profile_id,
            parent=None,
            type=tx_type,
            name=LOAN_SPECIAL_CATEGORY_NAME,
            defaults={
                'icon': LOAN_SPECIAL_CATEGORY_ICON,
                'color': LOAN_SPECIAL_CATEGORY_COLOR,
                'is_archived': False,
            },
        )
    elif category.is_archived:
        category.is_archived = False
        category.save(update_fields=['is_archived', 'updated_at'])
    return category


def _validate_cet_mode(raw_mode: str | None) -> str:
    if raw_mode not in VALID_CET_MODES:
        raise DomainError(
            detail='Modo de CET inválido.',
            code='INVALID_CET_MODE',
            status_code=400,
        )
    return raw_mode


def _validate_start_installment(
    start_installment: int | None,
    installments_count: int,
) -> int:
    if (
        start_installment is None
        or start_installment < 1
        or start_installment > installments_count
    ):
        raise DomainError(
            detail=(
                'A parcela inicial deve estar entre 1 e o total de parcelas.'
            ),
            code='INVALID_START_INSTALLMENT',
            status_code=400,
        )
    return start_installment


def calculate_loan_schedule(
    principal_cents: int,
    installments_count: int,
    cet_mode: str = LoanCetMode.MONTHLY,
    cet_rate_bps: int | None = None,
    total_expected_cents_override: int | None = None,
) -> LoanScheduleResult:
    principal_cents = _validate_principal_cents(principal_cents)
    installments_count = _validate_installments_count(installments_count)
    cet_mode = _validate_cet_mode(cet_mode)
    cet_rate_bps = _validate_interest_rate_bps(cet_rate_bps)

    if cet_rate_bps is None:
        i_m = 0.0
        cet_monthly_bps: int | None = None
        cet_annual_bps: int | None = None
    elif cet_rate_bps == 0:
        i_m = 0.0
        cet_monthly_bps = 0
        cet_annual_bps = 0
    elif cet_mode == LoanCetMode.MONTHLY:
        i_m = cet_rate_bps / 10000.0
        i_a = (1.0 + i_m) ** 12 - 1.0
        cet_monthly_bps = round(i_m * 10000)
        cet_annual_bps = round(i_a * 10000)
    else:
        i_a = cet_rate_bps / 10000.0
        i_m = (1.0 + i_a) ** (1.0 / 12.0) - 1.0
        cet_monthly_bps = round(i_m * 10000)
        cet_annual_bps = round(i_a * 10000)

    if total_expected_cents_override is not None:
        if total_expected_cents_override < principal_cents:
            raise DomainError(
                detail=(
                    'O valor total esperado não pode ser menor que o valor '
                    'solicitado.'
                ),
                code='TOTAL_BELOW_PRINCIPAL',
                status_code=400,
            )
        total_expected_cents = total_expected_cents_override
        installment_amounts = _distribute_cents(
            total_expected_cents,
            installments_count,
        )
        installment_cents = round(total_expected_cents / installments_count)
    elif i_m <= 0.0:
        total_expected_cents = principal_cents
        installment_amounts = _distribute_cents(
            total_expected_cents,
            installments_count,
        )
        installment_cents = round(total_expected_cents / installments_count)
    else:
        factor = (1.0 + i_m) ** installments_count
        pmt = principal_cents * (i_m * factor) / (factor - 1.0)
        pmt_rounded = round(pmt)
        if pmt_rounded * installments_count >= principal_cents:
            installment_cents = pmt_rounded
            total_expected_cents = installment_cents * installments_count
            installment_amounts = (installment_cents,) * installments_count
        else:
            total_expected_cents = principal_cents
            installment_amounts = _distribute_cents(
                total_expected_cents,
                installments_count,
            )
            installment_cents = round(
                total_expected_cents / installments_count
            )

    return LoanScheduleResult(
        cet_monthly_bps=cet_monthly_bps,
        cet_annual_bps=cet_annual_bps,
        installment_cents=installment_cents,
        total_expected_cents=total_expected_cents,
        total_interest_cents=max(0, total_expected_cents - principal_cents),
        installment_amounts=installment_amounts,
    )


def compute_loan_metrics(
    *,
    total_expected_cents: int,
    paid_cents: int,
    status: str,
    due_date: date | None,
    today: date | None = None,
) -> tuple[int, float, bool]:
    resolved_today = timezone.localdate() if today is None else today
    remaining_cents = max(0, total_expected_cents - paid_cents)

    if total_expected_cents > 0:
        progress_percent = round(
            min(100.0, max(0.0, (paid_cents / total_expected_cents) * 100)),
            2,
        )
    else:
        progress_percent = 0.0

    is_overdue = (
        status == LoanStatus.OPEN
        and due_date is not None
        and due_date < resolved_today
    )
    return remaining_cents, progress_percent, is_overdue


def _annotated_loans_queryset(profile_id: int):
    return (
        Loan.objects.filter(profile_id=profile_id)
        .select_related('account', 'category', 'recurrence_rule')
        .annotate(
            paid_cents=Coalesce(
                Sum('payments__amount_cents'),
                Value(0),
                output_field=BigIntegerField(),
            ),
            payments_count=Count('payments'),
        )
    )


def _load_rule_transactions_map(
    profile_id: int,
    loans: list[Loan],
) -> dict[int, list[Transaction]]:
    rule_ids = [
        loan.recurrence_rule_id
        for loan in loans
        if loan.recurrence_rule_id is not None
    ]
    if not rule_ids:
        return {}
    txs_by_rule: dict[int, list[Transaction]] = {}
    tx_qs = (
        Transaction.objects.filter(
            profile_id=profile_id,
            recurrence_rule_id__in=rule_ids,
        )
        .select_related('account')
        .order_by('installment_number', 'date_due', 'id')
    )
    for tx in tx_qs:
        if tx.recurrence_rule_id is not None:
            txs_by_rule.setdefault(tx.recurrence_rule_id, []).append(tx)
    return txs_by_rule


def _serialize_installment(
    tx: Transaction,
    *,
    loan: Loan,
    fallback_number: int,
    today: date,
) -> LoanInstallmentOut:
    return LoanInstallmentOut(
        transaction_id=tx.id,
        installment_number=tx.installment_number or fallback_number,
        installment_total=tx.installment_total or loan.installments_count,
        description=tx.description,
        amount_cents=tx.amount_cents,
        date_due=tx.date_due,
        date_effective=tx.date_effective,
        is_effective=tx.is_effective,
        is_overdue=(not tx.is_effective) and tx.date_due < today,
        account_id=tx.account_id,
        account_name=tx.account.name if tx.account is not None else None,
    )


def _serialize_loan(
    loan: Loan,
    *,
    rule_txs: list[Transaction] | None = None,
    today: date | None = None,
) -> LoanOut:
    resolved_today = timezone.localdate() if today is None else today
    schedule = calculate_loan_schedule(
        principal_cents=loan.principal_cents,
        installments_count=loan.installments_count,
        cet_mode=loan.cet_mode,
        cet_rate_bps=loan.interest_rate_bps,
        total_expected_cents_override=loan.total_expected_cents,
    )
    has_materialized = loan.recurrence_rule_id is not None
    effective_status = loan.status
    effective_paid_at: datetime | None = loan.paid_at

    if has_materialized:
        txs = rule_txs if rule_txs is not None else []
        effective_txs = [tx for tx in txs if tx.is_effective]
        pending_txs = [tx for tx in txs if not tx.is_effective]
        prior_count = max(0, loan.start_installment - 1)
        prior_paid_cents = _compute_prior_paid_cents(
            loan.total_expected_cents,
            loan.installments_count,
            loan.start_installment,
        )
        paid_cents = prior_paid_cents + sum(
            tx.amount_cents for tx in effective_txs
        )
        remaining_cents = sum(tx.amount_cents for tx in pending_txs)
        payments_count = len(effective_txs)
        generated_installments_count = (
            loan.installments_count - loan.start_installment + 1
        )
        paid_installments_count = prior_count + len(effective_txs)

        if loan.status != LoanStatus.CANCELLED and txs:
            if not pending_txs:
                effective_status = LoanStatus.PAID
                if effective_paid_at is None:
                    effective_paid_at = loan.updated_at
            else:
                effective_status = LoanStatus.OPEN
                effective_paid_at = None

        if loan.status == LoanStatus.CANCELLED:
            progress_denom = max(
                loan.total_expected_cents,
                paid_cents + remaining_cents,
            )
        else:
            progress_denom = (
                paid_cents + remaining_cents
                if (paid_cents + remaining_cents) > 0
                else loan.total_expected_cents
            )
        if progress_denom > 0:
            progress_percent = round(
                min(100.0, max(0.0, (paid_cents / progress_denom) * 100)),
                2,
            )
        else:
            progress_percent = 0.0

        is_overdue = effective_status == LoanStatus.OPEN and any(
            tx.date_due < resolved_today for tx in pending_txs
        )
        final_due_date = max(
            (tx.date_due for tx in txs),
            default=loan.due_date,
        )
    else:
        paid_cents = int(getattr(loan, 'paid_cents', 0) or 0)
        payments_count = int(getattr(loan, 'payments_count', 0) or 0)
        remaining_cents, progress_percent, is_overdue = compute_loan_metrics(
            total_expected_cents=loan.total_expected_cents,
            paid_cents=paid_cents,
            status=loan.status,
            due_date=loan.due_date,
            today=resolved_today,
        )
        generated_installments_count = 0
        paid_installments_count = (
            loan.installments_count
            if loan.status == LoanStatus.PAID
            else max(0, loan.start_installment - 1)
        )
        final_due_date = loan.due_date

    account = loan.account
    category = loan.category

    return LoanOut(
        id=loan.id,
        direction=loan.direction,
        counterparty_name=loan.counterparty_name,
        description=loan.description,
        principal_cents=loan.principal_cents,
        cet_mode=loan.cet_mode,
        interest_rate_bps=loan.interest_rate_bps,
        cet_monthly_bps=schedule.cet_monthly_bps,
        cet_annual_bps=schedule.cet_annual_bps,
        total_expected_cents=loan.total_expected_cents,
        start_date=loan.start_date,
        due_date=loan.due_date,
        final_due_date=final_due_date,
        installments_count=loan.installments_count,
        start_installment=loan.start_installment,
        generated_installments_count=generated_installments_count,
        paid_installments_count=paid_installments_count,
        installment_cents=schedule.installment_cents,
        total_interest_cents=schedule.total_interest_cents,
        account_id=loan.account_id,
        account_name=account.name if account is not None else None,
        category_id=loan.category_id,
        category_name=category.name if category is not None else None,
        category_icon=category.icon if category is not None else None,
        category_color=category.color if category is not None else None,
        has_materialized_installments=has_materialized,
        status=effective_status,
        paid_at=effective_paid_at,
        notes=loan.notes,
        created_at=loan.created_at,
        updated_at=loan.updated_at,
        paid_cents=paid_cents,
        remaining_cents=remaining_cents,
        progress_percent=progress_percent,
        payments_count=payments_count,
        is_overdue=is_overdue,
    )


def _serialize_payment(payment: LoanPayment) -> LoanPaymentOut:
    tx = payment.transaction
    return LoanPaymentOut(
        id=payment.id,
        loan_id=payment.loan_id,
        amount_cents=payment.amount_cents,
        payment_date=payment.payment_date,
        notes=payment.notes,
        transaction_id=payment.transaction_id,
        transaction_description=tx.description if tx is not None else None,
        created_at=payment.created_at,
        updated_at=payment.updated_at,
    )


def _get_annotated_loan_or_404(profile_id: int, loan_id: int) -> Loan:
    loan = _annotated_loans_queryset(profile_id).filter(pk=loan_id).first()
    if loan is None:
        raise DomainError(
            detail='Empréstimo não encontrado.',
            code='LOAN_NOT_FOUND',
            status_code=404,
        )
    return loan


def _get_account_or_404(profile_id: int, account_id: int) -> Account:
    account = Account.objects.filter(
        pk=account_id,
        profile_id=profile_id,
    ).first()
    if account is None:
        raise DomainError(
            detail='Conta não encontrada neste perfil.',
            code='ACCOUNT_NOT_FOUND',
            status_code=404,
        )
    return account


def _get_category_or_404(
    profile_id: int,
    category_id: int,
    expected_type: str,
) -> Category:
    category = Category.objects.filter(
        pk=category_id,
        profile_id=profile_id,
    ).first()
    if category is None:
        raise DomainError(
            detail='Categoria não encontrada neste perfil.',
            code='CATEGORY_NOT_FOUND',
            status_code=404,
        )
    if category.type != expected_type:
        raise DomainError(
            detail=(
                'A categoria selecionada não corresponde ao tipo do '
                'lançamento.'
            ),
            code='CATEGORY_TYPE_MISMATCH',
            status_code=400,
        )
    return category


def _validate_direction(raw_direction: str | None) -> str:
    if raw_direction not in VALID_DIRECTIONS:
        raise DomainError(
            detail='Direção de empréstimo inválida.',
            code='INVALID_LOAN_DIRECTION',
            status_code=400,
        )
    return raw_direction


def _validate_counterparty_name(raw_name: str | None) -> str:
    cleaned = raw_name.strip() if raw_name is not None else ''
    if not cleaned:
        raise DomainError(
            detail='O nome da contraparte é obrigatório.',
            code='INVALID_COUNTERPARTY_NAME',
            status_code=400,
        )
    if len(cleaned) > 120:
        raise DomainError(
            detail='O nome da contraparte deve ter no máximo 120 caracteres.',
            code='INVALID_COUNTERPARTY_NAME',
            status_code=400,
        )
    return cleaned


def _validate_description(raw_description: str | None) -> str:
    cleaned = raw_description.strip() if raw_description is not None else ''
    if len(cleaned) > 200:
        raise DomainError(
            detail='A descrição deve ter no máximo 200 caracteres.',
            code='INVALID_LOAN_DESCRIPTION',
            status_code=400,
        )
    return cleaned


def _validate_principal_cents(principal_cents: int | None) -> int:
    if principal_cents is None or principal_cents <= 0:
        raise DomainError(
            detail='O valor solicitado deve ser maior que zero.',
            code='INVALID_PRINCIPAL_AMOUNT',
            status_code=400,
        )
    return principal_cents


def _validate_interest_rate_bps(
    interest_rate_bps: int | None,
) -> int | None:
    if interest_rate_bps is None:
        return None
    if interest_rate_bps < 0:
        raise DomainError(
            detail='A taxa de juros não pode ser negativa.',
            code='INVALID_INTEREST_RATE',
            status_code=400,
        )
    return interest_rate_bps


def _validate_installments_count(installments_count: int | None) -> int:
    if installments_count is None or installments_count < 1:
        raise DomainError(
            detail='A quantidade de parcelas deve ser ao menos 1.',
            code='INVALID_INSTALLMENTS_COUNT',
            status_code=400,
        )
    return installments_count


def _materialize_loan_installments(
    *,
    profile_id: int,
    direction: str,
    counterparty_name: str,
    description: str,
    start_date: date,
    due_date: date | None,
    installments_count: int,
    start_installment: int,
    schedule: LoanScheduleResult,
    account: Account,
    category: Category,
    notes: str,
    existing_rule: RecurrenceRule | None = None,
) -> RecurrenceRule:
    if min(schedule.installment_amounts) <= 0:
        raise DomainError(
            detail=(
                'O valor total é insuficiente para dividir entre as parcelas.'
            ),
            code='INVALID_AMOUNT',
            status_code=400,
        )

    tx_type = _direction_to_tx_type(direction)
    rule_tx_type = _direction_to_rule_tx_type(direction)
    tx_description = _build_installment_description(
        counterparty_name,
        description,
    )
    first_due = due_date or start_date
    cleaned_notes = notes or None
    rule_total_installments = (
        installments_count if installments_count >= 2 else None
    )
    tx_installment_total = (
        installments_count if installments_count >= 2 else None
    )

    if existing_rule is None:
        rule = RecurrenceRule.objects.create(
            profile_id=profile_id,
            kind=RecurrenceKind.INSTALLMENT,
            transaction_type=rule_tx_type,
            description=tx_description,
            amount_cents=max(1, schedule.installment_cents),
            account=account,
            destination_account=None,
            credit_card=None,
            category=category,
            frequency=RecurrenceFrequency.MONTHLY,
            interval_count=1,
            day_of_month=first_due.day,
            start_date=first_due,
            end_date=None,
            total_installments=rule_total_installments,
            start_installment=start_installment,
            is_active=True,
            ignore_in_totals=False,
            notes=cleaned_notes,
        )
    else:
        rule = existing_rule
        rule.transaction_type = rule_tx_type
        rule.description = tx_description
        rule.amount_cents = max(1, schedule.installment_cents)
        rule.account = account
        rule.category = category
        rule.frequency = RecurrenceFrequency.MONTHLY
        rule.interval_count = 1
        rule.day_of_month = first_due.day
        rule.start_date = first_due
        rule.end_date = None
        rule.total_installments = rule_total_installments
        rule.start_installment = start_installment
        rule.is_active = True
        rule.notes = cleaned_notes
        rule.save()

    txs_to_create: list[Transaction] = []
    for k in range(start_installment, installments_count + 1):
        step = k - start_installment
        step_due = add_months_clamped(first_due, step)
        txs_to_create.append(
            Transaction(
                profile_id=profile_id,
                type=tx_type,
                description=tx_description,
                amount_cents=schedule.installment_amounts[k - 1],
                date_transaction=start_date,
                date_due=step_due,
                date_effective=None,
                is_effective=False,
                account=account,
                destination_account=None,
                credit_card=None,
                invoice=None,
                category=category,
                recurrence_type=RecurrenceType.INSTALLMENT,
                recurrence_rule=rule,
                occurrence_date=step_due,
                installment_number=k,
                installment_total=tx_installment_total,
                is_recurrence_override=False,
                ignore_in_totals=False,
                notes=cleaned_notes,
            )
        )

    Transaction.objects.bulk_create(txs_to_create)
    return rule


def sync_loans_for_recurrence_rules(
    profile_id: int,
    rule_ids: set[int] | list[int],
) -> None:
    cleaned_ids = {int(rid) for rid in rule_ids if rid is not None}
    if not cleaned_ids:
        return

    loans = list(
        Loan.objects.filter(
            profile_id=profile_id,
            recurrence_rule_id__in=cleaned_ids,
        ).exclude(status=LoanStatus.CANCELLED)
    )
    if not loans:
        return

    active_rule_ids = [
        loan.recurrence_rule_id
        for loan in loans
        if loan.recurrence_rule_id is not None
    ]
    counts_by_rule: dict[int, tuple[int, int]] = {}
    for row in (
        Transaction.objects.filter(
            profile_id=profile_id,
            recurrence_rule_id__in=active_rule_ids,
        )
        .values('recurrence_rule_id')
        .annotate(
            total_count=Count('id'),
            pending_count=Count('id', filter=Q(is_effective=False)),
        )
    ):
        counts_by_rule[int(row['recurrence_rule_id'])] = (
            int(row['total_count']),
            int(row['pending_count']),
        )

    now = timezone.now()
    for loan in loans:
        if loan.recurrence_rule_id is None:
            continue
        total_count, pending_count = counts_by_rule.get(
            loan.recurrence_rule_id,
            (0, 0),
        )
        if total_count == 0:
            continue
        if pending_count == 0 and loan.status == LoanStatus.OPEN:
            loan.status = LoanStatus.PAID
            loan.paid_at = loan.paid_at or now
            loan.save(update_fields=['status', 'paid_at', 'updated_at'])
        elif pending_count > 0 and loan.status == LoanStatus.PAID:
            loan.status = LoanStatus.OPEN
            loan.paid_at = None
            loan.save(update_fields=['status', 'paid_at', 'updated_at'])


def _sort_loan_items(items: list[LoanOut]) -> list[LoanOut]:
    return sorted(
        items,
        key=lambda item: (
            _STATUS_SORT_ORDER.get(item.status, 99),
            item.due_date is None,
            item.due_date or date.max,
            -item.created_at.timestamp(),
            -item.id,
        ),
    )


def list_loans(
    profile_id: int,
    direction: LoanDirectionFilter = 'all',
    status: LoanStatusFilter = 'open',
    search: str | None = None,
) -> LoansListOut:
    today = timezone.localdate()
    all_loans = list(_annotated_loans_queryset(profile_id))
    txs_by_rule = _load_rule_transactions_map(profile_id, all_loans)
    serialized_all = [
        _serialize_loan(
            loan,
            rule_txs=(
                txs_by_rule.get(loan.recurrence_rule_id, [])
                if loan.recurrence_rule_id is not None
                else None
            ),
            today=today,
        )
        for loan in all_loans
    ]

    open_lent_count = 0
    open_borrowed_count = 0
    paid_count = 0
    cancelled_count = 0
    total_receivable_cents = 0
    total_payable_cents = 0

    for item in serialized_all:
        if item.status == LoanStatus.OPEN:
            if item.direction == LoanDirection.LENT:
                open_lent_count += 1
                total_receivable_cents += item.remaining_cents
            else:
                open_borrowed_count += 1
                total_payable_cents += item.remaining_cents
        elif item.status == LoanStatus.PAID:
            paid_count += 1
        elif item.status == LoanStatus.CANCELLED:
            cancelled_count += 1

    summary = LoansSummaryOut(
        open_lent_count=open_lent_count,
        open_borrowed_count=open_borrowed_count,
        paid_count=paid_count,
        cancelled_count=cancelled_count,
        total_receivable_cents=total_receivable_cents,
        total_payable_cents=total_payable_cents,
        net_balance_cents=total_receivable_cents - total_payable_cents,
    )

    filtered = serialized_all
    if direction != 'all':
        filtered = [item for item in filtered if item.direction == direction]

    if status != 'all':
        filtered = [item for item in filtered if item.status == status]

    cleaned_search = (search or '').strip().lower()
    if cleaned_search:
        filtered = [
            item
            for item in filtered
            if cleaned_search in item.counterparty_name.lower()
            or cleaned_search in item.description.lower()
            or cleaned_search in item.notes.lower()
        ]

    return LoansListOut(items=_sort_loan_items(filtered), summary=summary)


@transaction.atomic
def create_loan(profile_id: int, payload: LoanCreateIn) -> LoanOut:
    direction = _validate_direction(payload.direction)
    counterparty_name = _validate_counterparty_name(payload.counterparty_name)
    description = _validate_description(payload.description)
    principal_cents = _validate_principal_cents(payload.principal_cents)
    cet_mode = _validate_cet_mode(payload.cet_mode)
    interest_rate_bps = _validate_interest_rate_bps(payload.interest_rate_bps)
    installments_count = _validate_installments_count(
        payload.installments_count
    )
    start_installment = _validate_start_installment(
        payload.start_installment,
        installments_count,
    )
    schedule = calculate_loan_schedule(
        principal_cents=principal_cents,
        installments_count=installments_count,
        cet_mode=cet_mode,
        cet_rate_bps=interest_rate_bps,
        total_expected_cents_override=payload.total_expected_cents,
    )

    notes = (payload.notes or '').strip()
    tx_type = _direction_to_tx_type(direction)

    account: Account | None = None
    if payload.account_id is not None:
        account = _get_account_or_404(profile_id, payload.account_id)

    category: Category | None = None
    if payload.category_id is not None:
        category = _get_category_or_404(
            profile_id=profile_id,
            category_id=payload.category_id,
            expected_type=tx_type,
        )
    elif account is not None:
        category = _get_or_create_loan_category(
            profile_id=profile_id,
            tx_type=tx_type,
        )

    rule: RecurrenceRule | None = None
    if account is not None:
        assert category is not None
        rule = _materialize_loan_installments(
            profile_id=profile_id,
            direction=direction,
            counterparty_name=counterparty_name,
            description=description,
            start_date=payload.start_date,
            due_date=payload.due_date,
            installments_count=installments_count,
            start_installment=start_installment,
            schedule=schedule,
            account=account,
            category=category,
            notes=notes,
        )

    loan = Loan.objects.create(
        profile_id=profile_id,
        account=account,
        category=category,
        recurrence_rule=rule,
        direction=direction,
        counterparty_name=counterparty_name,
        description=description,
        principal_cents=principal_cents,
        cet_mode=cet_mode,
        interest_rate_bps=interest_rate_bps,
        total_expected_cents=schedule.total_expected_cents,
        start_date=payload.start_date,
        due_date=payload.due_date,
        installments_count=installments_count,
        start_installment=start_installment,
        status=LoanStatus.OPEN,
        paid_at=None,
        notes=notes,
    )
    refreshed = _get_annotated_loan_or_404(profile_id, loan.id)
    txs_by_rule = _load_rule_transactions_map(profile_id, [refreshed])
    return _serialize_loan(
        refreshed,
        rule_txs=(
            txs_by_rule.get(refreshed.recurrence_rule_id, [])
            if refreshed.recurrence_rule_id is not None
            else None
        ),
    )


def get_loan_detail(profile_id: int, loan_id: int) -> LoanDetailOut:
    today = timezone.localdate()
    loan = _get_annotated_loan_or_404(profile_id, loan_id)
    txs_by_rule = _load_rule_transactions_map(profile_id, [loan])
    rule_txs = (
        txs_by_rule.get(loan.recurrence_rule_id, [])
        if loan.recurrence_rule_id is not None
        else None
    )
    loan_out = _serialize_loan(loan, rule_txs=rule_txs, today=today)
    payments_qs = (
        LoanPayment.objects.filter(loan_id=loan.id)
        .select_related('transaction')
        .order_by('-payment_date', '-created_at', '-id')
    )
    payments = [_serialize_payment(payment) for payment in payments_qs]
    installments = [
        _serialize_installment(
            tx,
            loan=loan,
            fallback_number=loan.start_installment + idx,
            today=today,
        )
        for idx, tx in enumerate(rule_txs or [])
    ]
    return LoanDetailOut(
        **loan_out.model_dump(),
        payments=payments,
        installments=installments,
    )


@transaction.atomic
def update_loan(
    profile_id: int,
    loan_id: int,
    payload: LoanPatchIn,
) -> LoanOut:
    loan = _get_annotated_loan_or_404(profile_id, loan_id)
    legacy_paid_cents = int(getattr(loan, 'paid_cents', 0) or 0)
    data = payload.model_dump(exclude_unset=True)

    old_direction = loan.direction
    old_principal = loan.principal_cents
    old_cet_mode = loan.cet_mode
    old_interest_rate_bps = loan.interest_rate_bps
    old_total_expected = loan.total_expected_cents
    old_start_date = loan.start_date
    old_due_date = loan.due_date
    old_installments_count = loan.installments_count
    old_start_installment = loan.start_installment
    old_account_id = loan.account_id
    old_rule = loan.recurrence_rule

    new_direction = (
        _validate_direction(data['direction'])
        if 'direction' in data and data['direction'] is not None
        else loan.direction
    )
    new_counterparty_name = (
        _validate_counterparty_name(data['counterparty_name'])
        if 'counterparty_name' in data
        else loan.counterparty_name
    )
    new_description = (
        _validate_description(data['description'])
        if 'description' in data
        else loan.description
    )
    new_principal = (
        _validate_principal_cents(data['principal_cents'])
        if 'principal_cents' in data
        else loan.principal_cents
    )
    new_cet_mode = (
        _validate_cet_mode(data['cet_mode'])
        if 'cet_mode' in data and data['cet_mode'] is not None
        else loan.cet_mode
    )

    if payload.clear_interest_rate:
        new_interest_rate_bps = None
    elif 'interest_rate_bps' in data:
        new_interest_rate_bps = _validate_interest_rate_bps(
            data['interest_rate_bps']
        )
    else:
        new_interest_rate_bps = loan.interest_rate_bps

    new_installments_count = (
        _validate_installments_count(data['installments_count'])
        if 'installments_count' in data
        else loan.installments_count
    )
    new_start_installment = _validate_start_installment(
        data['start_installment']
        if 'start_installment' in data
        else loan.start_installment,
        new_installments_count,
    )

    new_start_date = (
        data['start_date']
        if 'start_date' in data and data['start_date'] is not None
        else loan.start_date
    )
    if payload.clear_due_date:
        new_due_date = None
    elif 'due_date' in data:
        new_due_date = data['due_date']
    else:
        new_due_date = loan.due_date

    new_notes = (
        ('' if data['notes'] is None else data['notes'].strip())
        if 'notes' in data
        else loan.notes
    )

    if 'total_expected_cents' in data:
        if data['total_expected_cents'] is None:
            raise DomainError(
                detail='O valor total esperado não pode ser nulo.',
                code='TOTAL_BELOW_PRINCIPAL',
                status_code=400,
            )
        total_override: int | None = data['total_expected_cents']
    elif (
        new_principal != old_principal
        or new_cet_mode != old_cet_mode
        or new_interest_rate_bps != old_interest_rate_bps
        or payload.clear_interest_rate
        or (
            new_installments_count != old_installments_count
            and new_interest_rate_bps is not None
            and new_interest_rate_bps > 0
        )
    ):
        total_override = None
    else:
        total_override = loan.total_expected_cents

    if (
        old_rule is None
        and total_override is not None
        and total_override < legacy_paid_cents
    ):
        raise DomainError(
            detail=(
                'O valor total esperado não pode ser menor que o valor já '
                'pago.'
            ),
            code='TOTAL_BELOW_PAID',
            status_code=400,
        )

    schedule = calculate_loan_schedule(
        principal_cents=new_principal,
        installments_count=new_installments_count,
        cet_mode=new_cet_mode,
        cet_rate_bps=new_interest_rate_bps,
        total_expected_cents_override=total_override,
    )

    if old_rule is None and schedule.total_expected_cents < legacy_paid_cents:
        raise DomainError(
            detail=(
                'O valor total esperado não pode ser menor que o valor já '
                'pago.'
            ),
            code='TOTAL_BELOW_PAID',
            status_code=400,
        )

    if 'account_id' in data:
        if data['account_id'] is None:
            new_account = None
        else:
            new_account = _get_account_or_404(profile_id, data['account_id'])
    else:
        new_account = loan.account

    new_account_id = new_account.id if new_account is not None else None
    tx_type = _direction_to_tx_type(new_direction)

    if 'category_id' in data:
        if data['category_id'] is None:
            new_category = (
                _get_or_create_loan_category(profile_id, tx_type)
                if new_account is not None
                else None
            )
        else:
            new_category = _get_category_or_404(
                profile_id=profile_id,
                category_id=data['category_id'],
                expected_type=tx_type,
            )
    elif new_direction != old_direction:
        if new_account is not None:
            new_category = _get_or_create_loan_category(profile_id, tx_type)
        else:
            new_category = None
    elif new_account is not None and loan.category is None:
        new_category = _get_or_create_loan_category(profile_id, tx_type)
    else:
        new_category = loan.category

    structural_changed = (
        new_direction != old_direction
        or new_account_id != old_account_id
        or new_principal != old_principal
        or new_cet_mode != old_cet_mode
        or new_interest_rate_bps != old_interest_rate_bps
        or schedule.total_expected_cents != old_total_expected
        or new_installments_count != old_installments_count
        or new_start_installment != old_start_installment
        or new_start_date != old_start_date
        or new_due_date != old_due_date
    )

    if old_rule is not None:
        has_effective = Transaction.objects.filter(
            profile_id=profile_id,
            recurrence_rule_id=old_rule.id,
            is_effective=True,
        ).exists()
        if has_effective and structural_changed:
            raise DomainError(
                detail=(
                    'Não é possível alterar valores, conta ou estrutura de '
                    'parcelas de um empréstimo que já possui parcelas '
                    'efetivadas.'
                ),
                code='LOAN_HAS_EFFECTIVE_INSTALLMENTS',
                status_code=400,
            )

        if structural_changed:
            # No effective installments exist; rebuild or clear safely.
            Transaction.objects.filter(
                profile_id=profile_id,
                recurrence_rule_id=old_rule.id,
                is_effective=False,
            ).delete()
            if new_account is None:
                loan.recurrence_rule = None
                rule_to_delete_id: int | None = old_rule.id
            elif loan.status != LoanStatus.CANCELLED:
                assert new_category is not None
                _materialize_loan_installments(
                    profile_id=profile_id,
                    direction=new_direction,
                    counterparty_name=new_counterparty_name,
                    description=new_description,
                    start_date=new_start_date,
                    due_date=new_due_date,
                    installments_count=new_installments_count,
                    start_installment=new_start_installment,
                    schedule=schedule,
                    account=new_account,
                    category=new_category,
                    notes=new_notes,
                    existing_rule=old_rule,
                )
                rule_to_delete_id = None
            else:
                rule_to_delete_id = None
        else:
            rule_to_delete_id = None
            tx_description = _build_installment_description(
                new_counterparty_name,
                new_description,
            )
            cleaned_notes = new_notes or None
            old_rule.description = tx_description
            old_rule.category = new_category
            old_rule.notes = cleaned_notes
            old_rule.save(
                update_fields=[
                    'description',
                    'category',
                    'notes',
                    'updated_at',
                ]
            )
            Transaction.objects.filter(
                profile_id=profile_id,
                recurrence_rule_id=old_rule.id,
                is_effective=False,
            ).update(
                description=tx_description,
                category=new_category,
                notes=cleaned_notes,
                updated_at=timezone.now(),
            )
    else:
        rule_to_delete_id = None
        if new_account is not None:
            if loan.payments.exists():
                raise DomainError(
                    detail=(
                        'Não é possível vincular parcelas automáticas a um '
                        'empréstimo que já possui pagamentos manuais.'
                    ),
                    code='LOAN_HAS_MANUAL_PAYMENTS',
                    status_code=400,
                )
            assert new_category is not None
            loan.recurrence_rule = _materialize_loan_installments(
                profile_id=profile_id,
                direction=new_direction,
                counterparty_name=new_counterparty_name,
                description=new_description,
                start_date=new_start_date,
                due_date=new_due_date,
                installments_count=new_installments_count,
                start_installment=new_start_installment,
                schedule=schedule,
                account=new_account,
                category=new_category,
                notes=new_notes,
            )

    loan.direction = new_direction
    loan.counterparty_name = new_counterparty_name
    loan.description = new_description
    loan.principal_cents = new_principal
    loan.cet_mode = new_cet_mode
    loan.interest_rate_bps = new_interest_rate_bps
    loan.total_expected_cents = schedule.total_expected_cents
    loan.start_date = new_start_date
    loan.due_date = new_due_date
    loan.installments_count = new_installments_count
    loan.start_installment = new_start_installment
    loan.account = new_account
    loan.category = new_category
    loan.notes = new_notes

    if (
        loan.recurrence_rule_id is None
        and loan.total_expected_cents != old_total_expected
    ):
        if (
            loan.status == LoanStatus.OPEN
            and legacy_paid_cents >= loan.total_expected_cents
        ):
            loan.status = LoanStatus.PAID
            loan.paid_at = timezone.now()
        elif (
            loan.status == LoanStatus.PAID
            and legacy_paid_cents < loan.total_expected_cents
        ):
            loan.status = LoanStatus.OPEN
            loan.paid_at = None

    loan.save()
    if rule_to_delete_id is not None:
        RecurrenceRule.objects.filter(
            pk=rule_to_delete_id,
            profile_id=profile_id,
        ).delete()

    refreshed = _get_annotated_loan_or_404(profile_id, loan.id)
    txs_by_rule = _load_rule_transactions_map(profile_id, [refreshed])
    return _serialize_loan(
        refreshed,
        rule_txs=(
            txs_by_rule.get(refreshed.recurrence_rule_id, [])
            if refreshed.recurrence_rule_id is not None
            else None
        ),
    )


def delete_loan(profile_id: int, loan_id: int) -> None:
    attachment_paths: list[str] = []

    with transaction.atomic():
        loan = Loan.objects.filter(pk=loan_id, profile_id=profile_id).first()
        if loan is None:
            raise DomainError(
                detail='Empréstimo não encontrado.',
                code='LOAN_NOT_FOUND',
                status_code=404,
            )
        rule_id = loan.recurrence_rule_id
        # Delete payments first to respect PROTECT on LoanPayment.loan.
        loan.payments.all().delete()
        loan.delete()

        if rule_id is not None:
            rule_txs_qs = Transaction.objects.filter(
                profile_id=profile_id,
                recurrence_rule_id=rule_id,
            )
            attachment_paths.extend(
                path
                for path in rule_txs_qs.values_list(
                    'attachment_path',
                    flat=True,
                )
                if path
            )
            rule_txs_qs.delete()
            RecurrenceRule.objects.filter(
                pk=rule_id,
                profile_id=profile_id,
            ).delete()

    for rel_path in attachment_paths:
        delete_attachment_file(rel_path)


@transaction.atomic
def update_loan_status(
    profile_id: int,
    loan_id: int,
    payload: LoanStatusIn,
) -> LoanOut:
    if payload.status not in VALID_STATUSES:
        raise DomainError(
            detail='Status de empréstimo inválido.',
            code='INVALID_LOAN_STATUS',
            status_code=400,
        )
    loan = Loan.objects.filter(pk=loan_id, profile_id=profile_id).first()
    if loan is None:
        raise DomainError(
            detail='Empréstimo não encontrado.',
            code='LOAN_NOT_FOUND',
            status_code=404,
        )

    now = timezone.now()
    if loan.recurrence_rule_id is not None:
        if payload.status == LoanStatus.CANCELLED:
            Transaction.objects.filter(
                profile_id=profile_id,
                recurrence_rule_id=loan.recurrence_rule_id,
                is_effective=False,
            ).delete()
            RecurrenceRule.objects.filter(
                pk=loan.recurrence_rule_id,
                profile_id=profile_id,
            ).update(is_active=False, updated_at=now)
        elif payload.status == LoanStatus.PAID:
            Transaction.objects.filter(
                profile_id=profile_id,
                recurrence_rule_id=loan.recurrence_rule_id,
                is_effective=False,
            ).update(
                is_effective=True,
                date_effective=timezone.localdate(),
                updated_at=now,
            )

    loan.status = payload.status
    if payload.status == LoanStatus.PAID:
        if loan.paid_at is None:
            loan.paid_at = now
    else:
        loan.paid_at = None

    loan.save(update_fields=['status', 'paid_at', 'updated_at'])
    refreshed = _get_annotated_loan_or_404(profile_id, loan.id)
    txs_by_rule = _load_rule_transactions_map(profile_id, [refreshed])
    return _serialize_loan(
        refreshed,
        rule_txs=(
            txs_by_rule.get(refreshed.recurrence_rule_id, [])
            if refreshed.recurrence_rule_id is not None
            else None
        ),
    )


@transaction.atomic
def toggle_loan_installment_effective(
    profile_id: int,
    loan_id: int,
    transaction_id: int,
    payload: LoanInstallmentToggleIn | None = None,
) -> LoanDetailOut:
    loan = Loan.objects.filter(pk=loan_id, profile_id=profile_id).first()
    if loan is None:
        raise DomainError(
            detail='Empréstimo não encontrado.',
            code='LOAN_NOT_FOUND',
            status_code=404,
        )
    if loan.status == LoanStatus.CANCELLED:
        raise DomainError(
            detail=(
                'Não é possível alterar parcelas de um empréstimo cancelado.'
            ),
            code='LOAN_CANCELLED',
            status_code=400,
        )
    if loan.recurrence_rule_id is None:
        raise DomainError(
            detail=(
                'Este empréstimo não possui parcelas integradas a lançamentos.'
            ),
            code='LOAN_WITHOUT_INSTALLMENTS',
            status_code=400,
        )

    tx = Transaction.objects.filter(
        pk=transaction_id,
        profile_id=profile_id,
        recurrence_rule_id=loan.recurrence_rule_id,
    ).first()
    if tx is None:
        raise DomainError(
            detail='Parcela não encontrada para este empréstimo.',
            code='INSTALLMENT_NOT_FOUND',
            status_code=404,
        )

    from apps.transactions import services as tx_services
    from apps.transactions.schemas import ToggleEffectiveIn

    target_effective = not tx.is_effective
    explicit_date = (
        payload.payment_date
        if (payload is not None and target_effective)
        else None
    )
    tx_services.toggle_effective(
        profile_id=profile_id,
        tx_id=tx.id,
        payload=ToggleEffectiveIn(
            is_effective=target_effective,
            date_effective=explicit_date,
        ),
    )
    sync_loans_for_recurrence_rules(profile_id, {loan.recurrence_rule_id})
    return get_loan_detail(profile_id, loan.id)


def _create_payment_transaction(
    *,
    profile_id: int,
    loan: Loan,
    payload: LoanPaymentIn,
    cleaned_notes: str,
) -> Transaction:
    if payload.account_id is None:
        raise DomainError(
            detail='Informe a conta bancária para criar o lançamento.',
            code='ACCOUNT_REQUIRED',
            status_code=400,
        )

    account = _get_account_or_404(
        profile_id=profile_id,
        account_id=payload.account_id,
    )

    if loan.direction == LoanDirection.LENT:
        tx_type = TransactionType.INCOME
        prefix = 'Recebimento empréstimo'
    else:
        tx_type = TransactionType.EXPENSE
        prefix = 'Pagamento empréstimo'

    category: Category | None = None
    if payload.category_id is not None:
        category = _get_category_or_404(
            profile_id=profile_id,
            category_id=payload.category_id,
            expected_type=tx_type,
        )

    description = f'{prefix}: {loan.counterparty_name}'[:200]
    return Transaction.objects.create(
        profile_id=profile_id,
        type=tx_type,
        description=description,
        amount_cents=payload.amount_cents,
        date_transaction=payload.payment_date,
        date_due=payload.payment_date,
        date_effective=payload.payment_date,
        is_effective=True,
        account=account,
        destination_account=None,
        category=category,
        recurrence_type=RecurrenceType.VARIABLE,
        notes=cleaned_notes or None,
    )


@transaction.atomic
def create_loan_payment(
    profile_id: int,
    loan_id: int,
    payload: LoanPaymentIn,
) -> LoanPaymentResultOut:
    if payload.amount_cents <= 0:
        raise DomainError(
            detail='O valor do pagamento deve ser maior que zero.',
            code='INVALID_AMOUNT',
            status_code=400,
        )

    loan = _get_annotated_loan_or_404(profile_id, loan_id)
    if loan.status == LoanStatus.CANCELLED:
        raise DomainError(
            detail=(
                'Não é possível registrar pagamento em um empréstimo '
                'cancelado.'
            ),
            code='LOAN_CANCELLED',
            status_code=400,
        )

    cleaned_notes = (payload.notes or '').strip()

    if loan.recurrence_rule_id is not None:
        if payload.transaction_id is not None:
            target_tx = Transaction.objects.filter(
                pk=payload.transaction_id,
                profile_id=profile_id,
                recurrence_rule_id=loan.recurrence_rule_id,
            ).first()
            if target_tx is None:
                raise DomainError(
                    detail='Parcela não encontrada para este empréstimo.',
                    code='INSTALLMENT_NOT_FOUND',
                    status_code=404,
                )
            if target_tx.is_effective:
                raise DomainError(
                    detail='Esta parcela já está efetivada.',
                    code='INSTALLMENT_ALREADY_EFFECTIVE',
                    status_code=400,
                )
        else:
            target_tx = (
                Transaction.objects.filter(
                    profile_id=profile_id,
                    recurrence_rule_id=loan.recurrence_rule_id,
                    is_effective=False,
                )
                .order_by('installment_number', 'date_due', 'id')
                .first()
            )
            if target_tx is None:
                raise DomainError(
                    detail=(
                        'O valor do pagamento excede o saldo restante do '
                        'empréstimo.'
                    ),
                    code='PAYMENT_EXCEEDS_REMAINING',
                    status_code=400,
                )

        if payload.amount_cents != target_tx.amount_cents:
            raise DomainError(
                detail=(
                    'Em empréstimos integrados a lançamentos, informe o valor '
                    'exato da parcela ou utilize a efetivação direta da '
                    'parcela.'
                ),
                code='INSTALLMENT_AMOUNT_MISMATCH',
                status_code=400,
            )

        target_tx.is_effective = True
        target_tx.date_effective = payload.payment_date
        target_tx.save(
            update_fields=['is_effective', 'date_effective', 'updated_at']
        )

        payment = LoanPayment.objects.create(
            loan=loan,
            amount_cents=target_tx.amount_cents,
            payment_date=payload.payment_date,
            transaction=target_tx,
            notes=cleaned_notes,
        )
        sync_loans_for_recurrence_rules(profile_id, {loan.recurrence_rule_id})
        refreshed_loan = _get_annotated_loan_or_404(profile_id, loan.id)
        txs_by_rule = _load_rule_transactions_map(profile_id, [refreshed_loan])
        payment.transaction = target_tx
        rule_id = refreshed_loan.recurrence_rule_id
        return LoanPaymentResultOut(
            loan=_serialize_loan(
                refreshed_loan,
                rule_txs=txs_by_rule.get(rule_id, []),
            ),
            payment=_serialize_payment(payment),
        )

    paid_cents = int(getattr(loan, 'paid_cents', 0) or 0)
    remaining_cents = max(0, loan.total_expected_cents - paid_cents)
    if payload.amount_cents > remaining_cents:
        raise DomainError(
            detail=(
                'O valor do pagamento excede o saldo restante do empréstimo.'
            ),
            code='PAYMENT_EXCEEDS_REMAINING',
            status_code=400,
        )

    created_tx: Transaction | None = None
    if payload.create_transaction:
        created_tx = _create_payment_transaction(
            profile_id=profile_id,
            loan=loan,
            payload=payload,
            cleaned_notes=cleaned_notes,
        )

    payment = LoanPayment.objects.create(
        loan=loan,
        amount_cents=payload.amount_cents,
        payment_date=payload.payment_date,
        transaction=created_tx,
        notes=cleaned_notes,
    )

    new_paid_cents = paid_cents + payload.amount_cents
    if new_paid_cents >= loan.total_expected_cents:
        loan.status = LoanStatus.PAID
        if loan.paid_at is None:
            loan.paid_at = timezone.now()
        loan.save(update_fields=['status', 'paid_at', 'updated_at'])

    refreshed_loan = _get_annotated_loan_or_404(profile_id, loan.id)
    payment.transaction = created_tx
    return LoanPaymentResultOut(
        loan=_serialize_loan(refreshed_loan),
        payment=_serialize_payment(payment),
    )


@transaction.atomic
def delete_loan_payment(
    profile_id: int,
    loan_id: int,
    payment_id: int,
) -> LoanOut:
    loan = _get_annotated_loan_or_404(profile_id, loan_id)
    payment = (
        LoanPayment.objects.filter(
            pk=payment_id,
            loan_id=loan.id,
        )
        .select_related('transaction')
        .first()
    )
    if payment is None:
        raise DomainError(
            detail='Pagamento não encontrado para este empréstimo.',
            code='PAYMENT_NOT_FOUND',
            status_code=404,
        )

    if loan.recurrence_rule_id is not None:
        linked_tx = payment.transaction
        payment.delete()
        if (
            linked_tx is not None
            and linked_tx.recurrence_rule_id == loan.recurrence_rule_id
            and linked_tx.is_effective
        ):
            linked_tx.is_effective = False
            linked_tx.date_effective = None
            linked_tx.save(
                update_fields=['is_effective', 'date_effective', 'updated_at']
            )
            sync_loans_for_recurrence_rules(
                profile_id,
                {loan.recurrence_rule_id},
            )
        refreshed = _get_annotated_loan_or_404(profile_id, loan.id)
        txs_by_rule = _load_rule_transactions_map(profile_id, [refreshed])
        return _serialize_loan(
            refreshed,
            rule_txs=txs_by_rule.get(refreshed.recurrence_rule_id, []),
        )

    paid_cents = int(getattr(loan, 'paid_cents', 0) or 0)
    new_paid_cents = max(0, paid_cents - payment.amount_cents)
    payment.delete()

    if (
        loan.status == LoanStatus.PAID
        and new_paid_cents < loan.total_expected_cents
    ):
        loan.status = LoanStatus.OPEN
        loan.paid_at = None
        loan.save(update_fields=['status', 'paid_at', 'updated_at'])

    return _serialize_loan(_get_annotated_loan_or_404(profile_id, loan.id))
