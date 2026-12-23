import calendar
from datetime import date, datetime, time, timedelta

from core.exceptions import DomainError
from django.db import transaction
from django.db.models import Max, Q, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.accounts.models import Account
from apps.cards.models import (
    CardInvoice,
    ClosingMode,
    CreditCard,
    InvoicePayment,
    InvoiceStatus,
)
from apps.cards.schemas import (
    CardOverviewOut,
    CardsListOut,
    CardsTotalsOut,
    CreditCardIn,
    CreditCardPatchIn,
    InvoiceDetailOut,
    InvoicePaymentIn,
    InvoicePaymentOut,
    InvoiceSummaryOut,
)
from apps.transactions.models import (
    RecurrenceType,
    Transaction,
    TransactionType,
)
from apps.transactions.schemas import TransactionOut


def _add_months(year: int, month: int, delta: int) -> tuple[int, int]:
    total = year * 12 + (month - 1) + delta
    return total // 12, (total % 12) + 1


def _validate_period(year: int, month: int) -> None:
    if not (2000 <= year <= 2100) or not (1 <= month <= 12):
        raise DomainError(
            detail='Período informado inválido.',
            code='INVALID_PERIOD',
            status_code=400,
        )


def _resolve_period(
    year: int | None,
    month: int | None,
) -> tuple[int, int]:
    today = timezone.localdate()
    resolved_year = today.year if year is None else year
    resolved_month = today.month if month is None else month
    _validate_period(resolved_year, resolved_month)
    return resolved_year, resolved_month


def _month_end(year: int, month: int) -> date:
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, last_day)


def _date_to_aware_datetime(target_date: date) -> datetime:
    naive = datetime.combine(target_date, time(12, 0, 0))
    return timezone.make_aware(naive, timezone.get_current_timezone())


def _ensure_recurrences_materialized(
    profile_id: int,
    up_to_date: date,
) -> None:
    from apps.transactions.services import ensure_materialized

    ensure_materialized(profile_id=profile_id, up_to_date=up_to_date)


def _serialize_tx(tx: Transaction) -> TransactionOut:
    from apps.transactions import services as tx_services

    serializer = getattr(
        tx_services,
        'serialize_transaction',
        tx_services._serialize_transaction,
    )
    return serializer(tx)


def _get_card_or_404(profile_id: int, card_id: int) -> CreditCard:
    card = (
        CreditCard.objects.select_related('default_payment_account')
        .filter(pk=card_id, profile_id=profile_id)
        .first()
    )
    if card is None:
        raise DomainError(
            detail='Cartão de crédito não encontrado.',
            code='CARD_NOT_FOUND',
            status_code=404,
        )
    return card


def _get_invoice_or_404(profile_id: int, invoice_id: int) -> CardInvoice:
    invoice = (
        CardInvoice.objects.select_related(
            'credit_card',
            'credit_card__default_payment_account',
        )
        .filter(pk=invoice_id, credit_card__profile_id=profile_id)
        .first()
    )
    if invoice is None:
        raise DomainError(
            detail='Fatura não encontrada.',
            code='INVOICE_NOT_FOUND',
            status_code=404,
        )
    return invoice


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


def _clear_other_default_cards(
    profile_id: int,
    exclude_id: int | None = None,
) -> None:
    qs = CreditCard.objects.filter(profile_id=profile_id, is_default=True)
    if exclude_id is not None:
        qs = qs.exclude(pk=exclude_id)
    qs.update(is_default=False, updated_at=timezone.now())


def _validate_card_name(
    profile_id: int,
    raw_name: str | None,
    exclude_id: int | None = None,
) -> str:
    name = raw_name.strip() if raw_name is not None else ''
    if not name:
        raise DomainError(
            detail='O nome do cartão é obrigatório.',
            code='INVALID_CARD_NAME',
            status_code=400,
        )
    if len(name) > 100:
        raise DomainError(
            detail='O nome do cartão deve ter no máximo 100 caracteres.',
            code='INVALID_CARD_NAME',
            status_code=400,
        )
    qs = CreditCard.objects.filter(profile_id=profile_id, name__iexact=name)
    if exclude_id is not None:
        qs = qs.exclude(pk=exclude_id)
    if qs.exists():
        raise DomainError(
            detail='Já existe um cartão com este nome neste perfil.',
            code='DUPLICATE_CARD_NAME',
            status_code=409,
        )
    return name


def _validate_closing_config(
    closing_mode: str,
    closing_days_before_due: int | None,
    closing_day: int | None,
    due_day: int,
) -> tuple[int | None, int | None]:
    if not (1 <= due_day <= 31):
        raise DomainError(
            detail='O dia de vencimento deve estar entre 1 e 31.',
            code='INVALID_DUE_DAY',
            status_code=400,
        )

    if closing_mode == ClosingMode.DAYS_BEFORE_DUE:
        if closing_days_before_due is None or not (
            1 <= closing_days_before_due <= 28
        ):
            raise DomainError(
                detail=(
                    'Os dias antes do vencimento para fechamento devem '
                    'estar entre 1 e 28.'
                ),
                code='INVALID_CLOSING_DAYS',
                status_code=400,
            )
        return closing_days_before_due, None

    if closing_mode == ClosingMode.FIXED_DAY:
        if closing_day is None or not (1 <= closing_day <= 31):
            raise DomainError(
                detail='O dia fixo de fechamento deve estar entre 1 e 31.',
                code='INVALID_CLOSING_DAY',
                status_code=400,
            )
        return None, closing_day

    raise DomainError(
        detail='Modalidade de fechamento inválida.',
        code='INVALID_CLOSING_MODE',
        status_code=400,
    )


def compute_invoice_dates(
    card: CreditCard,
    year: int,
    month: int,
) -> tuple[date, date]:
    """Compute (closing_date, due_date) for a card invoice period."""
    _validate_period(year, month)
    last_day = calendar.monthrange(year, month)[1]
    due_date = date(year, month, min(card.due_day, last_day))

    if card.closing_mode == ClosingMode.DAYS_BEFORE_DUE:
        days_before = card.closing_days_before_due or 7
        closing_date = due_date - timedelta(days=days_before)
        return closing_date, due_date

    closing_day = card.closing_day or 1
    if closing_day < card.due_day:
        closing_date = date(year, month, min(closing_day, last_day))
    else:
        prev_year, prev_month = _add_months(year, month, -1)
        prev_last_day = calendar.monthrange(prev_year, prev_month)[1]
        closing_date = date(
            prev_year,
            prev_month,
            min(closing_day, prev_last_day),
        )
    return closing_date, due_date


def resolve_invoice_period_for_purchase(
    card: CreditCard,
    purchase_date: date,
) -> tuple[int, int]:
    """Resolve the first (year, month) whose closing_date > purchase_date.

    Purchases made on the exact closing_date belong to the NEXT invoice.
    """
    for offset in range(0, 4):
        cand_year, cand_month = _add_months(
            purchase_date.year,
            purchase_date.month,
            offset,
        )
        closing_date, _ = compute_invoice_dates(card, cand_year, cand_month)
        if closing_date > purchase_date:
            return cand_year, cand_month

    raise DomainError(
        detail='Não foi possível determinar a fatura para a data informada.',
        code='INVOICE_PERIOD_RESOLUTION_ERROR',
        status_code=400,
    )


def get_or_create_invoice(
    card: CreditCard,
    year: int,
    month: int,
) -> CardInvoice:
    _validate_period(year, month)
    closing_date, due_date = compute_invoice_dates(card, year, month)
    invoice, _ = CardInvoice.objects.get_or_create(
        credit_card=card,
        reference_year=year,
        reference_month=month,
        defaults={
            'closing_date': closing_date,
            'due_date': due_date,
            'status': InvoiceStatus.OPEN,
            'carryover_credit_cents': 0,
            'manually_reopened': False,
        },
    )
    return invoice


def allocate_purchase_to_invoice(
    card: CreditCard,
    purchase_date: date,
    month_offset: int = 0,
) -> CardInvoice:
    base_year, base_month = resolve_invoice_period_for_purchase(
        card=card,
        purchase_date=purchase_date,
    )
    target_year, target_month = _add_months(
        base_year,
        base_month,
        month_offset,
    )
    return get_or_create_invoice(card, target_year, target_month)


@transaction.atomic
def recompute_invoice_state(
    invoice: CardInvoice,
    today: date | None = None,
) -> CardInvoice:
    resolved_today = today or timezone.localdate()
    now = timezone.now()

    tx_qs = Transaction.objects.filter(
        invoice_id=invoice.id,
        credit_card_id=invoice.credit_card_id,
    )
    tx_agg = tx_qs.aggregate(
        gross_cents=Coalesce(
            Sum('amount_cents', filter=Q(type=TransactionType.EXPENSE)),
            Value(0),
        ),
        refunds_cents=Coalesce(
            Sum('amount_cents', filter=Q(type=TransactionType.INCOME)),
            Value(0),
        ),
    )
    gross_cents = int(tx_agg['gross_cents'])
    refunds_cents = int(tx_agg['refunds_cents'])

    pay_agg = InvoicePayment.objects.filter(invoice_id=invoice.id).aggregate(
        paid_cents=Coalesce(Sum('amount_cents'), Value(0)),
        latest_payment_date=Max('payment_date'),
    )
    paid_cents = int(pay_agg['paid_cents'])
    latest_payment_date: date | None = pay_agg['latest_payment_date']

    balance_after_credit = (
        gross_cents - refunds_cents - invoice.carryover_credit_cents
    )
    net_due_cents = max(0, balance_after_credit)

    if paid_cents > 0:
        excess_cents = max(0, paid_cents - balance_after_credit)
    elif gross_cents > 0 or refunds_cents > 0:
        excess_cents = max(0, -balance_after_credit)
    else:
        excess_cents = 0

    new_status = invoice.status
    new_closed_at = invoice.closed_at
    new_paid_at = invoice.paid_at
    new_manually_reopened = invoice.manually_reopened

    if paid_cents > 0 and paid_cents >= net_due_cents:
        new_status = InvoiceStatus.PAID
        new_paid_at = (
            _date_to_aware_datetime(latest_payment_date)
            if latest_payment_date is not None
            else (invoice.paid_at or now)
        )
        new_manually_reopened = False
        tx_qs.update(
            is_effective=True,
            date_effective=latest_payment_date or resolved_today,
            updated_at=now,
        )
    elif paid_cents > 0:
        new_status = InvoiceStatus.PARTIALLY_PAID
        new_paid_at = None
        tx_qs.update(
            is_effective=False,
            date_effective=None,
            updated_at=now,
        )
    elif (
        not invoice.manually_reopened
        and invoice.carryover_credit_cents > 0
        and (gross_cents - refunds_cents) > 0
        and net_due_cents == 0
    ):
        new_status = InvoiceStatus.PAID
        new_paid_at = invoice.paid_at or now
        tx_qs.update(
            is_effective=True,
            date_effective=invoice.due_date,
            updated_at=now,
        )
    else:
        new_paid_at = None
        tx_qs.update(
            is_effective=False,
            date_effective=None,
            updated_at=now,
        )
        if invoice.closed_at is not None:
            new_status = InvoiceStatus.CLOSED
        elif (
            not invoice.manually_reopened
            and resolved_today >= invoice.closing_date
            and net_due_cents > 0
        ):
            new_status = InvoiceStatus.CLOSED
            new_closed_at = now
        else:
            new_status = InvoiceStatus.OPEN

    invoice.status = new_status
    invoice.closed_at = new_closed_at
    invoice.paid_at = new_paid_at
    invoice.manually_reopened = new_manually_reopened
    invoice.save(
        update_fields=[
            'status',
            'closed_at',
            'paid_at',
            'manually_reopened',
            'updated_at',
        ]
    )

    next_year, next_month = _add_months(
        invoice.reference_year,
        invoice.reference_month,
        1,
    )
    if next_year <= 2100:
        next_invoice = CardInvoice.objects.filter(
            credit_card_id=invoice.credit_card_id,
            reference_year=next_year,
            reference_month=next_month,
        ).first()

        if excess_cents > 0:
            if next_invoice is None:
                next_invoice = get_or_create_invoice(
                    invoice.credit_card,
                    next_year,
                    next_month,
                )
            if next_invoice.carryover_credit_cents != excess_cents:
                next_invoice.carryover_credit_cents = excess_cents
                next_invoice.save(
                    update_fields=['carryover_credit_cents', 'updated_at']
                )
                recompute_invoice_state(next_invoice, today=resolved_today)
        elif (
            next_invoice is not None
            and next_invoice.carryover_credit_cents != 0
        ):
            next_invoice.carryover_credit_cents = 0
            next_invoice.save(
                update_fields=['carryover_credit_cents', 'updated_at']
            )
            recompute_invoice_state(next_invoice, today=resolved_today)

    return invoice


def _build_virtual_invoice_summary(
    card: CreditCard,
    year: int,
    month: int,
) -> InvoiceSummaryOut:
    closing_date, due_date = compute_invoice_dates(card, year, month)
    return InvoiceSummaryOut(
        id=None,
        reference_year=year,
        reference_month=month,
        closing_date=closing_date,
        due_date=due_date,
        status=InvoiceStatus.OPEN,
        gross_cents=0,
        refunds_cents=0,
        carryover_credit_cents=0,
        net_due_cents=0,
        paid_cents=0,
        remaining_cents=0,
    )


def _build_card_overviews(
    cards: list[CreditCard],
    year: int,
    month: int,
) -> list[CardOverviewOut]:
    if not cards:
        return []

    today = timezone.localdate()
    now = timezone.now()
    card_ids = [card.id for card in cards]

    invoices = list(
        CardInvoice.objects.filter(credit_card_id__in=card_ids).order_by(
            'credit_card_id',
            'reference_year',
            'reference_month',
        )
    )
    invoice_ids = [inv.id for inv in invoices]

    tx_totals_by_invoice: dict[int, tuple[int, int]] = {}
    paid_by_invoice: dict[int, int] = {}

    if invoice_ids:
        tx_rows = (
            Transaction.objects.filter(
                invoice_id__in=invoice_ids,
                credit_card_id__in=card_ids,
            )
            .values('invoice_id')
            .annotate(
                gross_cents=Coalesce(
                    Sum(
                        'amount_cents',
                        filter=Q(type=TransactionType.EXPENSE),
                    ),
                    Value(0),
                ),
                refunds_cents=Coalesce(
                    Sum(
                        'amount_cents',
                        filter=Q(type=TransactionType.INCOME),
                    ),
                    Value(0),
                ),
            )
        )
        for row in tx_rows:
            tx_totals_by_invoice[int(row['invoice_id'])] = (
                int(row['gross_cents']),
                int(row['refunds_cents']),
            )

        pay_rows = (
            InvoicePayment.objects.filter(invoice_id__in=invoice_ids)
            .values('invoice_id')
            .annotate(paid_cents=Coalesce(Sum('amount_cents'), Value(0)))
        )
        for row in pay_rows:
            paid_by_invoice[int(row['invoice_id'])] = int(row['paid_cents'])

    invoices_by_card: dict[int, list[CardInvoice]] = {}
    to_auto_close_ids: list[int] = []

    for inv in invoices:
        invoices_by_card.setdefault(inv.credit_card_id, []).append(inv)
        gross, refunds = tx_totals_by_invoice.get(inv.id, (0, 0))
        net_due = max(0, gross - refunds - inv.carryover_credit_cents)
        if (
            inv.status == InvoiceStatus.OPEN
            and inv.closed_at is None
            and not inv.manually_reopened
            and today >= inv.closing_date
            and net_due > 0
        ):
            inv.status = InvoiceStatus.CLOSED
            inv.closed_at = now
            to_auto_close_ids.append(inv.id)

    if to_auto_close_ids:
        CardInvoice.objects.filter(id__in=to_auto_close_ids).update(
            status=InvoiceStatus.CLOSED,
            closed_at=now,
            updated_at=now,
        )

    overviews: list[CardOverviewOut] = []
    for card in cards:
        card_invoices = invoices_by_card.get(card.id, [])
        open_amount_cents = 0
        current_summary: InvoiceSummaryOut | None = None
        current_invoice_open_cents = 0

        for inv in card_invoices:
            gross, refunds = tx_totals_by_invoice.get(inv.id, (0, 0))
            paid = paid_by_invoice.get(inv.id, 0)
            net_due = max(0, gross - refunds - inv.carryover_credit_cents)
            remaining = max(0, net_due - paid)

            inv_open = 0 if inv.status == InvoiceStatus.PAID else remaining
            open_amount_cents += inv_open

            if inv.reference_year == year and inv.reference_month == month:
                current_invoice_open_cents = inv_open
                current_summary = InvoiceSummaryOut(
                    id=inv.id,
                    reference_year=inv.reference_year,
                    reference_month=inv.reference_month,
                    closing_date=inv.closing_date,
                    due_date=inv.due_date,
                    status=inv.status,
                    gross_cents=gross,
                    refunds_cents=refunds,
                    carryover_credit_cents=inv.carryover_credit_cents,
                    net_due_cents=net_due,
                    paid_cents=paid,
                    remaining_cents=remaining,
                )

        if current_summary is None:
            current_summary = _build_virtual_invoice_summary(card, year, month)

        other_invoices_open_cents = max(
            0,
            open_amount_cents - current_invoice_open_cents,
        )
        available_limit_cents = card.credit_limit_cents - open_amount_cents

        overviews.append(
            CardOverviewOut(
                id=card.id,
                name=card.name,
                brand=card.brand,
                institution=card.institution,
                icon=card.icon,
                color=card.color,
                credit_limit_cents=card.credit_limit_cents,
                open_amount_cents=open_amount_cents,
                available_limit_cents=available_limit_cents,
                current_invoice_open_cents=current_invoice_open_cents,
                other_invoices_open_cents=other_invoices_open_cents,
                default_payment_account_id=card.default_payment_account_id,
                default_payment_account_name=(
                    card.default_payment_account.name
                ),
                closing_mode=card.closing_mode,
                closing_days_before_due=card.closing_days_before_due,
                closing_day=card.closing_day,
                due_day=card.due_day,
                is_default=card.is_default,
                is_archived=card.is_archived,
                invoice=current_summary,
            )
        )

    return overviews


def list_cards(
    profile_id: int,
    year: int | None = None,
    month: int | None = None,
    include_archived: bool = False,
) -> CardsListOut:
    resolved_year, resolved_month = _resolve_period(year, month)
    _ensure_recurrences_materialized(
        profile_id=profile_id,
        up_to_date=_month_end(resolved_year, resolved_month),
    )

    qs = CreditCard.objects.filter(profile_id=profile_id).select_related(
        'default_payment_account'
    )
    if not include_archived:
        qs = qs.filter(is_archived=False)

    cards = list(qs.order_by('-is_default', 'name'))
    items = _build_card_overviews(cards, resolved_year, resolved_month)

    totals = CardsTotalsOut(
        total_available_limit_cents=sum(
            item.available_limit_cents for item in items
        ),
        total_month_expenses_cents=sum(
            item.invoice.gross_cents for item in items
        ),
        total_invoices_cents=sum(item.invoice.net_due_cents for item in items),
    )
    return CardsListOut(items=items, totals=totals)


@transaction.atomic
def create_card(
    profile_id: int,
    payload: CreditCardIn,
) -> CardOverviewOut:
    name = _validate_card_name(profile_id, payload.name)

    if payload.credit_limit_cents < 0:
        raise DomainError(
            detail='O limite do cartão deve ser maior ou igual a zero.',
            code='INVALID_CREDIT_LIMIT',
            status_code=400,
        )

    closing_days_before_due, closing_day = _validate_closing_config(
        closing_mode=payload.closing_mode,
        closing_days_before_due=payload.closing_days_before_due,
        closing_day=payload.closing_day,
        due_day=payload.due_day,
    )

    account = _get_account_or_404(
        profile_id=profile_id,
        account_id=payload.default_payment_account_id,
    )

    institution = (
        payload.institution.strip() or None
        if payload.institution is not None
        else None
    )
    if institution is not None and len(institution) > 40:
        raise DomainError(
            detail='A instituição deve ter no máximo 40 caracteres.',
            code='INVALID_INSTITUTION',
            status_code=400,
        )

    icon = payload.icon.strip() or 'credit-card'
    color = payload.color.strip() or '#7C3AED'

    if payload.is_default:
        _clear_other_default_cards(profile_id=profile_id)

    card = CreditCard.objects.create(
        profile_id=profile_id,
        default_payment_account=account,
        name=name,
        brand=payload.brand,
        institution=institution,
        icon=icon[:40],
        color=color[:20],
        credit_limit_cents=payload.credit_limit_cents,
        closing_mode=payload.closing_mode,
        closing_days_before_due=closing_days_before_due,
        closing_day=closing_day,
        due_day=payload.due_day,
        is_default=payload.is_default,
        is_archived=False,
    )

    today = timezone.localdate()
    return CardOverviewOut(
        id=card.id,
        name=card.name,
        brand=card.brand,
        institution=card.institution,
        icon=card.icon,
        color=card.color,
        credit_limit_cents=card.credit_limit_cents,
        open_amount_cents=0,
        available_limit_cents=card.credit_limit_cents,
        current_invoice_open_cents=0,
        other_invoices_open_cents=0,
        default_payment_account_id=account.id,
        default_payment_account_name=account.name,
        closing_mode=card.closing_mode,
        closing_days_before_due=card.closing_days_before_due,
        closing_day=card.closing_day,
        due_day=card.due_day,
        is_default=card.is_default,
        is_archived=card.is_archived,
        invoice=_build_virtual_invoice_summary(card, today.year, today.month),
    )


@transaction.atomic
def update_card(
    profile_id: int,
    card_id: int,
    payload: CreditCardPatchIn,
) -> CardOverviewOut:
    card = _get_card_or_404(profile_id=profile_id, card_id=card_id)
    data = payload.model_dump(exclude_unset=True)

    if 'name' in data:
        card.name = _validate_card_name(
            profile_id=profile_id,
            raw_name=data['name'],
            exclude_id=card.pk,
        )

    if 'brand' in data and data['brand'] is not None:
        card.brand = data['brand']

    if 'institution' in data:
        raw_inst = data['institution']
        inst = raw_inst.strip() or None if raw_inst is not None else None
        if inst is not None and len(inst) > 40:
            raise DomainError(
                detail='A instituição deve ter no máximo 40 caracteres.',
                code='INVALID_INSTITUTION',
                status_code=400,
            )
        card.institution = inst

    if 'icon' in data and data['icon'] is not None:
        icon = data['icon'].strip()
        if not icon:
            raise DomainError(
                detail='O ícone do cartão não pode ser vazio.',
                code='INVALID_CARD_ICON',
                status_code=400,
            )
        card.icon = icon[:40]

    if 'color' in data and data['color'] is not None:
        color = data['color'].strip()
        if not color:
            raise DomainError(
                detail='A cor do cartão não pode ser vazia.',
                code='INVALID_CARD_COLOR',
                status_code=400,
            )
        card.color = color[:20]

    if 'credit_limit_cents' in data and data['credit_limit_cents'] is not None:
        if data['credit_limit_cents'] < 0:
            raise DomainError(
                detail='O limite do cartão deve ser maior ou igual a zero.',
                code='INVALID_CREDIT_LIMIT',
                status_code=400,
            )
        card.credit_limit_cents = data['credit_limit_cents']

    if (
        'default_payment_account_id' in data
        and data['default_payment_account_id'] is not None
    ):
        account = _get_account_or_404(
            profile_id=profile_id,
            account_id=data['default_payment_account_id'],
        )
        card.default_payment_account = account

    closing_fields = {
        'closing_mode',
        'closing_days_before_due',
        'closing_day',
        'due_day',
    }
    if closing_fields.intersection(data.keys()):
        target_mode = (
            data['closing_mode']
            if data.get('closing_mode') is not None
            else card.closing_mode
        )
        target_days_before = (
            data['closing_days_before_due']
            if 'closing_days_before_due' in data
            else card.closing_days_before_due
        )
        target_closing_day = (
            data['closing_day'] if 'closing_day' in data else card.closing_day
        )
        target_due_day = (
            data['due_day']
            if data.get('due_day') is not None
            else card.due_day
        )

        validated_days_before, validated_closing_day = (
            _validate_closing_config(
                closing_mode=target_mode,
                closing_days_before_due=target_days_before,
                closing_day=target_closing_day,
                due_day=target_due_day,
            )
        )
        card.closing_mode = target_mode
        card.closing_days_before_due = validated_days_before
        card.closing_day = validated_closing_day
        card.due_day = target_due_day

    if 'is_default' in data and data['is_default'] is not None:
        if data['is_default']:
            if card.is_archived:
                raise DomainError(
                    detail=(
                        'Não é possível definir um cartão arquivado '
                        'como padrão.'
                    ),
                    code='ARCHIVED_CARD_DEFAULT',
                    status_code=400,
                )
            _clear_other_default_cards(
                profile_id=profile_id,
                exclude_id=card.pk,
            )
            card.is_default = True
        else:
            card.is_default = False

    card.save()
    today = timezone.localdate()
    return _build_card_overviews([card], today.year, today.month)[0]


@transaction.atomic
def toggle_archive_card(
    profile_id: int,
    card_id: int,
) -> CardOverviewOut:
    card = _get_card_or_404(profile_id=profile_id, card_id=card_id)
    card.is_archived = not card.is_archived
    if card.is_archived and card.is_default:
        card.is_default = False
    card.save(update_fields=['is_archived', 'is_default', 'updated_at'])
    today = timezone.localdate()
    return _build_card_overviews([card], today.year, today.month)[0]


def get_invoice_detail(
    profile_id: int,
    card_id: int,
    year: int,
    month: int,
) -> InvoiceDetailOut:
    _validate_period(year, month)
    card = _get_card_or_404(profile_id=profile_id, card_id=card_id)
    _ensure_recurrences_materialized(
        profile_id=profile_id,
        up_to_date=_month_end(year, month),
    )

    invoice = CardInvoice.objects.filter(
        credit_card_id=card.id,
        reference_year=year,
        reference_month=month,
    ).first()

    if invoice is None:
        return InvoiceDetailOut(
            card_id=card.id,
            card_name=card.name,
            card_color=card.color,
            summary=_build_virtual_invoice_summary(card, year, month),
            transactions=[],
            payments=[],
        )

    txs = list(
        Transaction.objects.filter(
            profile_id=profile_id,
            invoice_id=invoice.id,
            credit_card_id=card.id,
        )
        .select_related(
            'account',
            'destination_account',
            'credit_card',
            'category',
            'category__parent',
        )
        .prefetch_related('tags')
        .order_by('date_transaction', 'id')
    )
    payments = list(
        InvoicePayment.objects.filter(invoice_id=invoice.id)
        .select_related('account')
        .order_by('payment_date', 'id')
    )

    gross_cents = sum(
        tx.amount_cents for tx in txs if tx.type == TransactionType.EXPENSE
    )
    refunds_cents = sum(
        tx.amount_cents for tx in txs if tx.type == TransactionType.INCOME
    )
    paid_cents = sum(p.amount_cents for p in payments)
    net_due_cents = max(
        0,
        gross_cents - refunds_cents - invoice.carryover_credit_cents,
    )
    remaining_cents = max(0, net_due_cents - paid_cents)

    today = timezone.localdate()
    if (
        invoice.status == InvoiceStatus.OPEN
        and invoice.closed_at is None
        and not invoice.manually_reopened
        and today >= invoice.closing_date
        and net_due_cents > 0
    ):
        now = timezone.now()
        invoice.status = InvoiceStatus.CLOSED
        invoice.closed_at = now
        invoice.save(update_fields=['status', 'closed_at', 'updated_at'])

    summary = InvoiceSummaryOut(
        id=invoice.id,
        reference_year=invoice.reference_year,
        reference_month=invoice.reference_month,
        closing_date=invoice.closing_date,
        due_date=invoice.due_date,
        status=invoice.status,
        gross_cents=gross_cents,
        refunds_cents=refunds_cents,
        carryover_credit_cents=invoice.carryover_credit_cents,
        net_due_cents=net_due_cents,
        paid_cents=paid_cents,
        remaining_cents=remaining_cents,
    )

    payments_out = [
        InvoicePaymentOut(
            id=payment.id,
            account_id=payment.account_id,
            account_name=payment.account.name,
            transaction_id=payment.transaction_id,
            amount_cents=payment.amount_cents,
            payment_date=payment.payment_date,
            notes=payment.notes,
        )
        for payment in payments
    ]

    return InvoiceDetailOut(
        card_id=card.id,
        card_name=card.name,
        card_color=card.color,
        summary=summary,
        transactions=[_serialize_tx(tx) for tx in txs],
        payments=payments_out,
    )


@transaction.atomic
def register_invoice_payment(
    profile_id: int,
    invoice_id: int,
    payload: InvoicePaymentIn,
) -> InvoiceDetailOut:
    invoice = _get_invoice_or_404(profile_id=profile_id, invoice_id=invoice_id)

    if payload.amount_cents <= 0:
        raise DomainError(
            detail='O valor do pagamento deve ser maior que zero.',
            code='INVALID_PAYMENT_AMOUNT',
            status_code=400,
        )

    account = _get_account_or_404(
        profile_id=profile_id,
        account_id=payload.account_id,
    )
    notes = (
        payload.notes.strip() or None if payload.notes is not None else None
    )

    description = (
        f'Pagamento fatura {invoice.credit_card.name} '
        f'({invoice.reference_month:02d}/{invoice.reference_year})'
    )[:200]

    payment_tx = Transaction.objects.create(
        profile_id=profile_id,
        type=TransactionType.INVOICE_PAYMENT,
        description=description,
        amount_cents=payload.amount_cents,
        date_transaction=payload.payment_date,
        date_due=payload.payment_date,
        date_effective=payload.payment_date,
        is_effective=True,
        account=account,
        destination_account=None,
        credit_card_id=None,
        invoice_id=invoice.id,
        category=None,
        recurrence_type=RecurrenceType.VARIABLE,
        notes=notes,
    )

    InvoicePayment.objects.create(
        invoice=invoice,
        account=account,
        transaction=payment_tx,
        amount_cents=payload.amount_cents,
        payment_date=payload.payment_date,
        notes=notes,
    )

    recompute_invoice_state(invoice)
    return get_invoice_detail(
        profile_id=profile_id,
        card_id=invoice.credit_card_id,
        year=invoice.reference_year,
        month=invoice.reference_month,
    )


@transaction.atomic
def reopen_invoice(
    profile_id: int,
    invoice_id: int,
) -> InvoiceDetailOut:
    invoice = _get_invoice_or_404(profile_id=profile_id, invoice_id=invoice_id)
    now = timezone.now()

    payment_tx_ids = list(
        InvoicePayment.objects.filter(invoice_id=invoice.id).values_list(
            'transaction_id',
            flat=True,
        )
    )
    InvoicePayment.objects.filter(invoice_id=invoice.id).delete()
    if payment_tx_ids:
        Transaction.objects.filter(
            id__in=payment_tx_ids,
            type=TransactionType.INVOICE_PAYMENT,
        ).delete()

    Transaction.objects.filter(
        invoice_id=invoice.id,
        credit_card_id=invoice.credit_card_id,
    ).update(
        is_effective=False,
        date_effective=None,
        updated_at=now,
    )

    invoice.status = InvoiceStatus.OPEN
    invoice.closed_at = None
    invoice.paid_at = None
    invoice.manually_reopened = True
    invoice.save(
        update_fields=[
            'status',
            'closed_at',
            'paid_at',
            'manually_reopened',
            'updated_at',
        ]
    )

    recompute_invoice_state(invoice)
    return get_invoice_detail(
        profile_id=profile_id,
        card_id=invoice.credit_card_id,
        year=invoice.reference_year,
        month=invoice.reference_month,
    )


@transaction.atomic
def close_invoice(
    profile_id: int,
    invoice_id: int,
) -> InvoiceDetailOut:
    invoice = _get_invoice_or_404(profile_id=profile_id, invoice_id=invoice_id)
    if invoice.status == InvoiceStatus.PAID:
        raise DomainError(
            detail='Não é possível fechar uma fatura que já está paga.',
            code='INVOICE_ALREADY_PAID',
            status_code=400,
        )

    invoice.closed_at = invoice.closed_at or timezone.now()
    invoice.manually_reopened = False
    invoice.save(
        update_fields=['closed_at', 'manually_reopened', 'updated_at']
    )

    recompute_invoice_state(invoice)
    return get_invoice_detail(
        profile_id=profile_id,
        card_id=invoice.credit_card_id,
        year=invoice.reference_year,
        month=invoice.reference_month,
    )
