from datetime import date

from core.exceptions import DomainError
from django.db import transaction
from django.db.models import BigIntegerField, Count, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.accounts.models import Account
from apps.categories.models import Category
from apps.loans.models import Loan, LoanDirection, LoanPayment, LoanStatus
from apps.loans.schemas import (
    LoanCreateIn,
    LoanDetailOut,
    LoanDirectionFilter,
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
from apps.transactions.models import (
    RecurrenceType,
    Transaction,
    TransactionType,
)

VALID_DIRECTIONS = frozenset({LoanDirection.LENT, LoanDirection.BORROWED})
VALID_STATUSES = frozenset(
    {LoanStatus.OPEN, LoanStatus.PAID, LoanStatus.CANCELLED}
)
_STATUS_SORT_ORDER = {
    LoanStatus.OPEN: 0,
    LoanStatus.PAID: 1,
    LoanStatus.CANCELLED: 2,
}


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
    return Loan.objects.filter(profile_id=profile_id).annotate(
        paid_cents=Coalesce(
            Sum('payments__amount_cents'),
            Value(0),
            output_field=BigIntegerField(),
        ),
        payments_count=Count('payments'),
    )


def _serialize_loan(
    loan: Loan,
    *,
    today: date | None = None,
) -> LoanOut:
    paid_cents = int(getattr(loan, 'paid_cents', 0) or 0)
    payments_count = int(getattr(loan, 'payments_count', 0) or 0)
    remaining_cents, progress_percent, is_overdue = compute_loan_metrics(
        total_expected_cents=loan.total_expected_cents,
        paid_cents=paid_cents,
        status=loan.status,
        due_date=loan.due_date,
        today=today,
    )
    return LoanOut(
        id=loan.id,
        direction=loan.direction,
        counterparty_name=loan.counterparty_name,
        description=loan.description,
        principal_cents=loan.principal_cents,
        interest_rate_bps=loan.interest_rate_bps,
        total_expected_cents=loan.total_expected_cents,
        start_date=loan.start_date,
        due_date=loan.due_date,
        installments_count=loan.installments_count,
        status=loan.status,
        paid_at=loan.paid_at,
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
            detail='O valor principal deve ser maior que zero.',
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
    serialized_all = [_serialize_loan(loan, today=today) for loan in all_loans]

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
    interest_rate_bps = _validate_interest_rate_bps(payload.interest_rate_bps)
    installments_count = _validate_installments_count(
        payload.installments_count
    )

    total_expected_cents = (
        principal_cents
        if payload.total_expected_cents is None
        else payload.total_expected_cents
    )
    if total_expected_cents < principal_cents:
        raise DomainError(
            detail=(
                'O valor total esperado não pode ser menor que o valor '
                'principal.'
            ),
            code='TOTAL_BELOW_PRINCIPAL',
            status_code=400,
        )

    notes = (payload.notes or '').strip()

    loan = Loan.objects.create(
        profile_id=profile_id,
        direction=direction,
        counterparty_name=counterparty_name,
        description=description,
        principal_cents=principal_cents,
        interest_rate_bps=interest_rate_bps,
        total_expected_cents=total_expected_cents,
        start_date=payload.start_date,
        due_date=payload.due_date,
        installments_count=installments_count,
        status=LoanStatus.OPEN,
        paid_at=None,
        notes=notes,
    )
    return _serialize_loan(_get_annotated_loan_or_404(profile_id, loan.id))


def get_loan_detail(profile_id: int, loan_id: int) -> LoanDetailOut:
    loan = _get_annotated_loan_or_404(profile_id, loan_id)
    loan_out = _serialize_loan(loan)
    payments_qs = (
        LoanPayment.objects.filter(loan_id=loan.id)
        .select_related('transaction')
        .order_by('-payment_date', '-created_at', '-id')
    )
    payments = [_serialize_payment(payment) for payment in payments_qs]
    return LoanDetailOut(
        **loan_out.model_dump(),
        payments=payments,
    )


@transaction.atomic
def update_loan(
    profile_id: int,
    loan_id: int,
    payload: LoanPatchIn,
) -> LoanOut:
    loan = _get_annotated_loan_or_404(profile_id, loan_id)
    paid_cents = int(getattr(loan, 'paid_cents', 0) or 0)
    data = payload.model_dump(exclude_unset=True)
    previous_total_expected = loan.total_expected_cents

    if 'direction' in data and data['direction'] is not None:
        loan.direction = _validate_direction(data['direction'])

    if 'counterparty_name' in data:
        loan.counterparty_name = _validate_counterparty_name(
            data['counterparty_name']
        )

    if 'description' in data:
        loan.description = _validate_description(data['description'])

    if 'principal_cents' in data:
        loan.principal_cents = _validate_principal_cents(
            data['principal_cents']
        )

    if payload.clear_interest_rate:
        loan.interest_rate_bps = None
    elif 'interest_rate_bps' in data:
        loan.interest_rate_bps = _validate_interest_rate_bps(
            data['interest_rate_bps']
        )

    if 'total_expected_cents' in data:
        if data['total_expected_cents'] is None:
            raise DomainError(
                detail='O valor total esperado não pode ser nulo.',
                code='TOTAL_BELOW_PRINCIPAL',
                status_code=400,
            )
        loan.total_expected_cents = data['total_expected_cents']

    if loan.total_expected_cents < paid_cents:
        raise DomainError(
            detail=(
                'O valor total esperado não pode ser menor que o valor já '
                'pago.'
            ),
            code='TOTAL_BELOW_PAID',
            status_code=400,
        )

    if loan.total_expected_cents < loan.principal_cents:
        raise DomainError(
            detail=(
                'O valor total esperado não pode ser menor que o valor '
                'principal.'
            ),
            code='TOTAL_BELOW_PRINCIPAL',
            status_code=400,
        )

    if 'start_date' in data and data['start_date'] is not None:
        loan.start_date = data['start_date']

    if payload.clear_due_date:
        loan.due_date = None
    elif 'due_date' in data:
        loan.due_date = data['due_date']

    if 'installments_count' in data:
        loan.installments_count = _validate_installments_count(
            data['installments_count']
        )

    if 'notes' in data:
        loan.notes = '' if data['notes'] is None else data['notes'].strip()

    if loan.total_expected_cents != previous_total_expected:
        if (
            loan.status == LoanStatus.OPEN
            and paid_cents >= loan.total_expected_cents
        ):
            loan.status = LoanStatus.PAID
            loan.paid_at = timezone.now()
        elif (
            loan.status == LoanStatus.PAID
            and paid_cents < loan.total_expected_cents
        ):
            loan.status = LoanStatus.OPEN
            loan.paid_at = None

    loan.save()
    return _serialize_loan(_get_annotated_loan_or_404(profile_id, loan.id))


@transaction.atomic
def delete_loan(profile_id: int, loan_id: int) -> None:
    loan = Loan.objects.filter(pk=loan_id, profile_id=profile_id).first()
    if loan is None:
        raise DomainError(
            detail='Empréstimo não encontrado.',
            code='LOAN_NOT_FOUND',
            status_code=404,
        )
    # Delete payments first to respect PROTECT on LoanPayment.loan.
    # Linked bank transactions remain untouched.
    loan.payments.all().delete()
    loan.delete()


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

    loan.status = payload.status
    if payload.status == LoanStatus.PAID:
        if loan.paid_at is None:
            loan.paid_at = timezone.now()
    else:
        loan.paid_at = None

    loan.save(update_fields=['status', 'paid_at', 'updated_at'])
    return _serialize_loan(_get_annotated_loan_or_404(profile_id, loan.id))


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

    cleaned_notes = (payload.notes or '').strip()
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
    payment = LoanPayment.objects.filter(
        pk=payment_id,
        loan_id=loan.id,
    ).first()
    if payment is None:
        raise DomainError(
            detail='Pagamento não encontrado para este empréstimo.',
            code='PAYMENT_NOT_FOUND',
            status_code=404,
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
