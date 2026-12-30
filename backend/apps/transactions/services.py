import calendar
from datetime import date, timedelta

from core.exceptions import DomainError
from django.db import transaction
from django.db.models import Exists, OuterRef, Q, Sum, Value
from django.db.models.functions import Coalesce
from django.http import FileResponse
from django.utils import timezone
from ninja import UploadedFile

from apps.accounts.models import Account
from apps.categories.models import Category, Tag
from apps.categories.schemas import TagOut
from apps.transactions.attachments import (
    build_attachment_response,
    delete_attachment_file,
    extract_display_filename,
    save_attachment,
)
from apps.transactions.models import (
    RecurrenceException,
    RecurrenceFrequency,
    RecurrenceKind,
    RecurrenceRule,
    RecurrenceType,
    Transaction,
    TransactionTag,
    TransactionType,
)
from apps.transactions.schemas import (
    BatchEffectiveIn,
    DateReference,
    RecurrenceConfigIn,
    RecurrenceScope,
    RecurrenceTypeLiteral,
    ToggleEffectiveIn,
    TransactionBatchDeleteIn,
    TransactionBatchResultOut,
    TransactionBatchUpdateIn,
    TransactionCreateIn,
    TransactionListOut,
    TransactionListSummaryOut,
    TransactionOut,
    TransactionPatchIn,
    TransactionSortBy,
    TransactionStatusFilter,
    TxType,
)

SORT_MAPPING: dict[str, tuple[str, ...]] = {
    'date_due_asc': ('date_due', 'id'),
    'date_due_desc': ('-date_due', '-id'),
    'date_transaction_desc': ('-date_transaction', '-id'),
    'amount_desc': ('-amount_cents', '-id'),
    'amount_asc': ('amount_cents', 'id'),
}


def _advance_date(
    base_date: date,
    step: int,
    frequency: str,
    interval_count: int = 1,
    day_of_month: int | None = None,
) -> date:
    if step == 0:
        return base_date
    if frequency == RecurrenceFrequency.DAILY:
        return base_date + timedelta(days=step * interval_count)
    if frequency == RecurrenceFrequency.WEEKLY:
        return base_date + timedelta(weeks=step * interval_count)
    if frequency == RecurrenceFrequency.BIWEEKLY:
        return base_date + timedelta(weeks=step * 2 * interval_count)
    if frequency == RecurrenceFrequency.MONTHLY:
        total_months = (
            base_date.year * 12 + (base_date.month - 1)
        ) + step * interval_count
        year = total_months // 12
        month = (total_months % 12) + 1
        target_day = (
            day_of_month if day_of_month is not None else base_date.day
        )
        last_day = calendar.monthrange(year, month)[1]
        return date(year, month, min(target_day, last_day))
    if frequency == RecurrenceFrequency.YEARLY:
        year = base_date.year + step * interval_count
        month = base_date.month
        target_day = (
            day_of_month if day_of_month is not None else base_date.day
        )
        last_day = calendar.monthrange(year, month)[1]
        return date(year, month, min(target_day, last_day))
    raise DomainError(
        detail='Frequência de recorrência inválida.',
        code='INVALID_FREQUENCY',
        status_code=400,
    )


def _get_credit_card_or_404(profile_id: int, card_id: int):
    from apps.cards.models import CreditCard

    card = CreditCard.objects.filter(
        pk=card_id,
        profile_id=profile_id,
    ).first()
    if card is None:
        raise DomainError(
            detail='Cartão de crédito não encontrado neste perfil.',
            code='CARD_NOT_FOUND',
            status_code=404,
        )
    return card


def _recompute_invoices(invoice_ids: set[int]) -> None:
    if not invoice_ids:
        return
    from apps.cards.models import CardInvoice
    from apps.cards.services import recompute_invoice_state

    invoices = CardInvoice.objects.select_related('credit_card').filter(
        id__in=invoice_ids
    )
    for inv in invoices:
        recompute_invoice_state(inv)


def _sync_loans_for_rules(profile_id: int, rule_ids: set[int]) -> None:
    if not rule_ids:
        return
    from apps.loans.services import sync_loans_for_recurrence_rules

    sync_loans_for_recurrence_rules(profile_id, rule_ids)


def _assert_tx_mutable(tx: Transaction) -> None:
    if tx.type == TransactionType.INVOICE_PAYMENT:
        raise DomainError(
            detail=(
                'Para alterar ou estornar um pagamento de fatura, '
                'utilize a ação Reabrir fatura no cartão.'
            ),
            code='INVOICE_PAYMENT_LOCKED',
            status_code=400,
        )
    if tx.invoice_id is not None and tx.invoice is not None:
        if tx.invoice.status == 'paid':
            raise DomainError(
                detail=(
                    'Reabra a fatura antes de editar ou excluir '
                    'lançamentos já pagos.'
                ),
                code='INVOICE_ALREADY_PAID',
                status_code=400,
            )


def _validate_description(raw_description: str | None) -> str:
    cleaned = raw_description.strip() if raw_description is not None else ''
    if not cleaned:
        raise DomainError(
            detail='A descrição do lançamento é obrigatória.',
            code='INVALID_DESCRIPTION',
            status_code=400,
        )
    if len(cleaned) > 200:
        raise DomainError(
            detail='A descrição deve ter no máximo 200 caracteres.',
            code='INVALID_DESCRIPTION',
            status_code=400,
        )
    return cleaned


def _validate_amount(amount_cents: int | None) -> int:
    if amount_cents is None or amount_cents <= 0:
        raise DomainError(
            detail='O valor do lançamento deve ser maior que zero.',
            code='INVALID_AMOUNT',
            status_code=400,
        )
    return amount_cents


def _clean_notes(raw_notes: str | None) -> str | None:
    if raw_notes is None:
        return None
    cleaned = raw_notes.strip()
    return cleaned or None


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
            detail='A categoria selecionada não corresponde ao tipo do '
            'lançamento.',
            code='CATEGORY_TYPE_MISMATCH',
            status_code=400,
        )
    return category


def _validate_tags(profile_id: int, tag_ids: list[int]) -> list[int]:
    unique_ids = list(dict.fromkeys(tag_ids))
    if not unique_ids:
        return []
    found_count = Tag.objects.filter(
        profile_id=profile_id,
        id__in=unique_ids,
    ).count()
    if found_count != len(unique_ids):
        raise DomainError(
            detail='Uma ou mais tags não foram encontradas neste perfil.',
            code='TAG_NOT_FOUND',
            status_code=404,
        )
    return unique_ids


def _base_tx_queryset(profile_id: int):
    return (
        Transaction.objects.filter(profile_id=profile_id)
        .select_related(
            'account',
            'destination_account',
            'credit_card',
            'invoice',
            'category',
            'category__parent',
            'recurrence_rule',
        )
        .prefetch_related('tags')
    )


def _get_transaction_or_404(profile_id: int, tx_id: int) -> Transaction:
    tx = _base_tx_queryset(profile_id).filter(pk=tx_id).first()
    if tx is None:
        raise DomainError(
            detail='Lançamento não encontrado.',
            code='TRANSACTION_NOT_FOUND',
            status_code=404,
        )
    return tx


def _serialize_transaction(tx: Transaction) -> TransactionOut:
    account = tx.account
    destination_account = tx.destination_account
    category = tx.category
    parent_category_name = (
        category.parent.name
        if category is not None and category.parent is not None
        else None
    )
    tags_out = [
        TagOut(
            id=tag.id,
            name=tag.name,
            color=tag.color,
            is_archived=tag.is_archived,
            usage_count=0,
        )
        for tag in tx.tags.all()
    ]
    return TransactionOut(
        id=tx.id,
        type=tx.type,
        description=tx.description,
        amount_cents=tx.amount_cents,
        date_transaction=tx.date_transaction,
        date_due=tx.date_due,
        date_effective=tx.date_effective,
        is_effective=tx.is_effective,
        ignore_in_totals=tx.ignore_in_totals,
        account_id=tx.account_id,
        account_name=account.name if account is not None else None,
        destination_account_id=tx.destination_account_id,
        destination_account_name=(
            destination_account.name
            if destination_account is not None
            else None
        ),
        credit_card_id=tx.credit_card_id,
        credit_card_name=(
            tx.credit_card.name if tx.credit_card is not None else None
        ),
        invoice_id=tx.invoice_id,
        category_id=tx.category_id,
        category_name=category.name if category is not None else None,
        category_color=category.color if category is not None else None,
        category_icon=category.icon if category is not None else None,
        parent_category_name=parent_category_name,
        recurrence_type=tx.recurrence_type,
        recurrence_rule_id=tx.recurrence_rule_id,
        installment_number=tx.installment_number,
        installment_total=tx.installment_total,
        is_recurrence_override=tx.is_recurrence_override,
        tags=tags_out,
        notes=tx.notes,
        has_attachment=bool(tx.attachment_path),
        attachment_filename=extract_display_filename(tx.attachment_path),
        created_at=tx.created_at,
    )


def _replace_transaction_tags(
    transaction_ids: list[int],
    tag_ids: list[int],
) -> None:
    if not transaction_ids:
        return
    TransactionTag.objects.filter(transaction_id__in=transaction_ids).delete()
    if tag_ids:
        links = [
            TransactionTag(transaction_id=tx_id, tag_id=tag_id)
            for tx_id in transaction_ids
            for tag_id in tag_ids
        ]
        TransactionTag.objects.bulk_create(links, ignore_conflicts=True)


def _load_rule_series_tags(rule_ids: list[int]) -> dict[int, list[int]]:
    if not rule_ids:
        return {}
    tx_rows = list(
        Transaction.objects.filter(recurrence_rule_id__in=rule_ids)
        .order_by('recurrence_rule_id', 'is_recurrence_override', 'id')
        .values_list('recurrence_rule_id', 'id')
    )
    template_tx_by_rule: dict[int, int] = {}
    for rule_id, tx_id in tx_rows:
        if rule_id not in template_tx_by_rule:
            template_tx_by_rule[rule_id] = tx_id

    if not template_tx_by_rule:
        return {}

    tx_to_rule = {
        tx_id: rule_id for rule_id, tx_id in template_tx_by_rule.items()
    }
    tag_links = TransactionTag.objects.filter(
        transaction_id__in=list(template_tx_by_rule.values())
    ).values_list('transaction_id', 'tag_id')

    tags_by_rule: dict[int, list[int]] = {}
    for tx_id, tag_id in tag_links:
        rule_id = tx_to_rule[tx_id]
        tags_by_rule.setdefault(rule_id, []).append(tag_id)
    return tags_by_rule


def ensure_materialized(profile_id: int, up_to_date: date) -> int:
    rules = list(
        RecurrenceRule.objects.select_related('credit_card')
        .filter(
            profile_id=profile_id,
            kind=RecurrenceKind.FIXED,
            is_active=True,
            start_date__lte=up_to_date,
        )
        .order_by('id')
    )
    if not rules:
        return 0

    rule_ids = [rule.id for rule in rules]

    existing_by_rule: dict[int, set[date]] = {}
    for rule_id, occ_date in Transaction.objects.filter(
        recurrence_rule_id__in=rule_ids,
        occurrence_date__isnull=False,
    ).values_list('recurrence_rule_id', 'occurrence_date'):
        existing_by_rule.setdefault(rule_id, set()).add(occ_date)

    exceptions_by_rule: dict[int, set[date]] = {}
    for rule_id, occ_date in RecurrenceException.objects.filter(
        recurrence_rule_id__in=rule_ids,
    ).values_list('recurrence_rule_id', 'occurrence_date'):
        exceptions_by_rule.setdefault(rule_id, set()).add(occ_date)

    tags_by_rule = _load_rule_series_tags(rule_ids)

    to_create: list[Transaction] = []
    pending_keys: list[tuple[int, date]] = []
    touched_invoice_ids: set[int] = set()

    for rule in rules:
        effective_limit = (
            min(up_to_date, rule.end_date)
            if rule.end_date is not None
            else up_to_date
        )
        if rule.start_date > effective_limit:
            continue

        existing_dates = existing_by_rule.get(rule.id, set())
        exception_dates = exceptions_by_rule.get(rule.id, set())
        step = 0
        while True:
            occ_date = _advance_date(
                base_date=rule.start_date,
                step=step,
                frequency=rule.frequency,
                interval_count=rule.interval_count,
                day_of_month=rule.day_of_month,
            )
            if occ_date > effective_limit:
                break
            step += 1
            if occ_date in existing_dates or occ_date in exception_dates:
                continue

            inv_id: int | None = None
            tx_due = occ_date
            if (
                rule.credit_card_id is not None
                and rule.credit_card is not None
            ):
                from apps.cards.services import allocate_purchase_to_invoice

                inv = allocate_purchase_to_invoice(
                    card=rule.credit_card,
                    purchase_date=occ_date,
                    month_offset=0,
                )
                inv_id = inv.id
                tx_due = inv.due_date
                touched_invoice_ids.add(inv.id)

            to_create.append(
                Transaction(
                    profile_id=rule.profile_id,
                    type=rule.transaction_type,
                    description=rule.description,
                    amount_cents=rule.amount_cents,
                    date_transaction=occ_date,
                    date_due=tx_due,
                    date_effective=None,
                    is_effective=False,
                    account_id=rule.account_id,
                    destination_account_id=rule.destination_account_id,
                    credit_card_id=rule.credit_card_id,
                    invoice_id=inv_id,
                    category_id=rule.category_id,
                    recurrence_type=RecurrenceType.FIXED,
                    recurrence_rule_id=rule.id,
                    occurrence_date=occ_date,
                    installment_number=None,
                    installment_total=None,
                    is_recurrence_override=False,
                    ignore_in_totals=rule.ignore_in_totals,
                    notes=rule.notes,
                )
            )
            pending_keys.append((rule.id, occ_date))

    if not to_create:
        return 0

    with transaction.atomic():
        before_count = Transaction.objects.filter(
            recurrence_rule_id__in=rule_ids,
            occurrence_date__isnull=False,
        ).count()
        Transaction.objects.bulk_create(to_create, ignore_conflicts=True)
        after_count = Transaction.objects.filter(
            recurrence_rule_id__in=rule_ids,
            occurrence_date__isnull=False,
        ).count()

        if any(tags_by_rule.get(rule_id) for rule_id, _ in pending_keys):
            pending_set = set(pending_keys)
            pending_rule_ids = {rule_id for rule_id, _ in pending_keys}
            pending_dates = {occ_date for _, occ_date in pending_keys}
            created_rows = Transaction.objects.filter(
                recurrence_rule_id__in=pending_rule_ids,
                occurrence_date__in=pending_dates,
            ).values_list('id', 'recurrence_rule_id', 'occurrence_date')

            tag_links = [
                TransactionTag(transaction_id=tx_id, tag_id=tag_id)
                for tx_id, rule_id, occ_date in created_rows
                if (rule_id, occ_date) in pending_set
                for tag_id in tags_by_rule.get(rule_id, [])
            ]
            if tag_links:
                TransactionTag.objects.bulk_create(
                    tag_links,
                    ignore_conflicts=True,
                )

        if touched_invoice_ids:
            _recompute_invoices(touched_invoice_ids)

    return max(0, after_count - before_count)


@transaction.atomic
def create_balance_adjustment(
    profile_id: int,
    account_id: int,
    delta_cents: int,
    adj_date: date,
    description: str,
    category_id: int | None = None,
) -> Transaction:
    if delta_cents == 0:
        raise DomainError(
            detail='A diferença para ajuste de saldo deve ser diferente '
            'de zero.',
            code='ZERO_ADJUSTMENT',
            status_code=400,
        )

    account = _get_account_or_404(profile_id=profile_id, account_id=account_id)
    tx_type = (
        TransactionType.INCOME if delta_cents > 0 else TransactionType.EXPENSE
    )

    if category_id is not None:
        category = _get_category_or_404(
            profile_id=profile_id,
            category_id=category_id,
            expected_type=tx_type,
        )
    else:
        category = (
            Category.objects.filter(
                profile_id=profile_id,
                parent__isnull=True,
                type=tx_type,
                name__iexact='Outros',
            )
            .order_by('is_archived', 'id')
            .first()
        )
        if category is None:
            category = Category.objects.create(
                profile_id=profile_id,
                parent=None,
                name='Outros',
                type=tx_type,
                icon='circle-ellipsis',
                color='#64748B',
            )

    cleaned_description = (description or '').strip() or 'Ajuste de saldo'
    if len(cleaned_description) > 200:
        cleaned_description = cleaned_description[:200]

    return Transaction.objects.create(
        profile_id=profile_id,
        type=tx_type,
        description=cleaned_description,
        amount_cents=abs(delta_cents),
        date_transaction=adj_date,
        date_due=adj_date,
        date_effective=adj_date,
        is_effective=True,
        account=account,
        destination_account=None,
        category=category,
        recurrence_type=RecurrenceType.VARIABLE,
    )


def _resolve_create_relations(
    profile_id: int,
    payload: TransactionCreateIn,
):
    if payload.type == TransactionType.TRANSFER:
        if payload.credit_card_id is not None:
            raise DomainError(
                detail='Transferências não podem usar cartão de crédito.',
                code='CARD_NOT_ALLOWED_ON_TRANSFER',
                status_code=400,
            )
        if (
            payload.account_id is None
            or payload.destination_account_id is None
        ):
            raise DomainError(
                detail='Transferências exigem conta de origem e conta de '
                'destino.',
                code='TRANSFER_ACCOUNTS_REQUIRED',
                status_code=400,
            )
        if payload.account_id == payload.destination_account_id:
            raise DomainError(
                detail='A conta de origem e a conta de destino devem ser '
                'distintas.',
                code='SAME_TRANSFER_ACCOUNT',
                status_code=400,
            )
        account = _get_account_or_404(profile_id, payload.account_id)
        destination_account = _get_account_or_404(
            profile_id,
            payload.destination_account_id,
        )
        return account, destination_account, None, None

    if payload.destination_account_id is not None:
        raise DomainError(
            detail='Conta de destino só é permitida em transferências.',
            code='DESTINATION_ACCOUNT_NOT_ALLOWED',
            status_code=400,
        )

    if payload.account_id is not None and payload.credit_card_id is not None:
        raise DomainError(
            detail=(
                'Informe apenas uma conta bancária OU um cartão de crédito.'
            ),
            code='ACCOUNT_AND_CARD_EXCLUSIVE',
            status_code=400,
        )

    if payload.account_id is None and payload.credit_card_id is None:
        raise DomainError(
            detail='Informe a conta ou o cartão de crédito do lançamento.',
            code='ACCOUNT_REQUIRED',
            status_code=400,
        )

    if payload.category_id is None:
        raise DomainError(
            detail='Informe a categoria do lançamento.',
            code='CATEGORY_REQUIRED',
            status_code=400,
        )

    account = (
        _get_account_or_404(profile_id, payload.account_id)
        if payload.account_id is not None
        else None
    )
    credit_card = (
        _get_credit_card_or_404(profile_id, payload.credit_card_id)
        if payload.credit_card_id is not None
        else None
    )
    category = _get_category_or_404(
        profile_id=profile_id,
        category_id=payload.category_id,
        expected_type=payload.type,
    )
    return account, None, credit_card, category


@transaction.atomic
def create_transaction(
    profile_id: int,
    payload: TransactionCreateIn,
) -> TransactionOut:
    description = _validate_description(payload.description)
    amount_cents = _validate_amount(payload.amount_cents)
    notes = _clean_notes(payload.notes)
    account, destination_account, credit_card, category = (
        _resolve_create_relations(
            profile_id=profile_id,
            payload=payload,
        )
    )
    tag_ids = _validate_tags(profile_id, payload.tag_ids)

    date_transaction = payload.date_transaction
    if credit_card is not None:
        from apps.cards.services import allocate_purchase_to_invoice

        first_invoice = allocate_purchase_to_invoice(
            card=credit_card,
            purchase_date=date_transaction,
            month_offset=0,
        )
        date_due = first_invoice.due_date
        is_effective = False
        date_effective = None
    else:
        first_invoice = None
        date_due = payload.date_due or date_transaction
        is_effective = payload.is_effective
        date_effective = (
            (payload.date_effective or date_due) if is_effective else None
        )

    if payload.recurrence_type == RecurrenceType.VARIABLE:
        tx = Transaction.objects.create(
            profile_id=profile_id,
            type=payload.type,
            description=description,
            amount_cents=amount_cents,
            date_transaction=date_transaction,
            date_due=date_due,
            date_effective=date_effective,
            is_effective=is_effective,
            account=account,
            destination_account=destination_account,
            credit_card=credit_card,
            invoice=first_invoice,
            category=category,
            recurrence_type=RecurrenceType.VARIABLE,
            ignore_in_totals=payload.ignore_in_totals,
            notes=notes,
        )
        _replace_transaction_tags([tx.id], tag_ids)
        if first_invoice is not None:
            _recompute_invoices({first_invoice.id})
        return _serialize_transaction(
            _get_transaction_or_404(profile_id, tx.id)
        )

    if payload.recurrence_type == RecurrenceType.INSTALLMENT:
        rec = payload.recurrence
        if rec is None:
            raise DomainError(
                detail='Configuração de recorrência é obrigatória para '
                'lançamentos parcelados.',
                code='RECURRENCE_CONFIG_REQUIRED',
                status_code=400,
            )
        if rec.interval_count < 1:
            raise DomainError(
                detail='O intervalo da recorrência deve ser maior ou igual '
                'a 1.',
                code='INVALID_INTERVAL_COUNT',
                status_code=400,
            )
        if rec.total_installments is None or rec.total_installments < 2:
            raise DomainError(
                detail='O total de parcelas deve ser no mínimo 2.',
                code='INVALID_TOTAL_INSTALLMENTS',
                status_code=400,
            )
        if not (1 <= rec.start_installment <= rec.total_installments):
            raise DomainError(
                detail='A parcela inicial deve estar entre 1 e o total '
                'de parcelas.',
                code='INVALID_START_INSTALLMENT',
                status_code=400,
            )

        count = rec.total_installments - rec.start_installment + 1
        if rec.amount_mode == 'total_divided':
            if amount_cents < count:
                raise DomainError(
                    detail='O valor total é insuficiente para dividir entre '
                    'as parcelas.',
                    code='INVALID_AMOUNT',
                    status_code=400,
                )
            base_amount = amount_cents // count
            remainder = amount_cents % count
        else:
            base_amount = amount_cents
            remainder = 0

        rule_start_date = (
            date_transaction if credit_card is not None else date_due
        )
        day_of_month = (
            rule_start_date.day
            if rec.frequency
            in (RecurrenceFrequency.MONTHLY, RecurrenceFrequency.YEARLY)
            else None
        )
        rule = RecurrenceRule.objects.create(
            profile_id=profile_id,
            kind=RecurrenceKind.INSTALLMENT,
            transaction_type=payload.type,
            description=description,
            amount_cents=base_amount,
            account=account,
            destination_account=destination_account,
            credit_card=credit_card,
            category=category,
            frequency=rec.frequency,
            interval_count=rec.interval_count,
            day_of_month=day_of_month,
            start_date=rule_start_date,
            end_date=None,
            total_installments=rec.total_installments,
            start_installment=rec.start_installment,
            is_active=True,
            ignore_in_totals=payload.ignore_in_totals,
            notes=notes,
        )

        created_txs: list[Transaction] = []
        touched_invoice_ids: set[int] = set()
        for step in range(count):
            if credit_card is not None:
                from apps.cards.services import allocate_purchase_to_invoice

                step_invoice = allocate_purchase_to_invoice(
                    card=credit_card,
                    purchase_date=date_transaction,
                    month_offset=step,
                )
                touched_invoice_ids.add(step_invoice.id)
                occ_date = step_invoice.due_date
                step_due = step_invoice.due_date
            else:
                step_invoice = None
                occ_date = _advance_date(
                    base_date=date_due,
                    step=step,
                    frequency=rec.frequency,
                    interval_count=rec.interval_count,
                    day_of_month=day_of_month,
                )
                step_due = occ_date

            inst_amount = (
                base_amount + remainder
                if step == 0 and rec.amount_mode == 'total_divided'
                else base_amount
            )
            inst_effective = is_effective if step == 0 else False
            inst_date_effective = (
                date_effective if (step == 0 and is_effective) else None
            )
            created_txs.append(
                Transaction(
                    profile_id=profile_id,
                    type=payload.type,
                    description=description,
                    amount_cents=inst_amount,
                    date_transaction=date_transaction,
                    date_due=step_due,
                    date_effective=inst_date_effective,
                    is_effective=inst_effective,
                    account=account,
                    destination_account=destination_account,
                    credit_card=credit_card,
                    invoice=step_invoice,
                    category=category,
                    recurrence_type=RecurrenceType.INSTALLMENT,
                    recurrence_rule=rule,
                    occurrence_date=occ_date,
                    installment_number=rec.start_installment + step,
                    installment_total=rec.total_installments,
                    is_recurrence_override=False,
                    ignore_in_totals=payload.ignore_in_totals,
                    notes=notes,
                )
            )

        Transaction.objects.bulk_create(created_txs)
        persisted_ids = list(
            Transaction.objects.filter(recurrence_rule=rule)
            .order_by('installment_number', 'id')
            .values_list('id', flat=True)
        )
        _replace_transaction_tags(persisted_ids, tag_ids)
        if touched_invoice_ids:
            _recompute_invoices(touched_invoice_ids)
        return _serialize_transaction(
            _get_transaction_or_404(profile_id, persisted_ids[0])
        )

    # Fixed recurrence
    rec = payload.recurrence or RecurrenceConfigIn()
    if rec.interval_count < 1:
        raise DomainError(
            detail='O intervalo da recorrência deve ser maior ou igual a 1.',
            code='INVALID_INTERVAL_COUNT',
            status_code=400,
        )
    rule_start_date = date_transaction if credit_card is not None else date_due
    if rec.end_date is not None and rec.end_date < rule_start_date:
        raise DomainError(
            detail='A data final da recorrência não pode ser anterior ao '
            'vencimento inicial.',
            code='INVALID_DATE_RANGE',
            status_code=400,
        )

    day_of_month = (
        rule_start_date.day
        if rec.frequency
        in (RecurrenceFrequency.MONTHLY, RecurrenceFrequency.YEARLY)
        else None
    )
    rule = RecurrenceRule.objects.create(
        profile_id=profile_id,
        kind=RecurrenceKind.FIXED,
        transaction_type=payload.type,
        description=description,
        amount_cents=amount_cents,
        account=account,
        destination_account=destination_account,
        credit_card=credit_card,
        category=category,
        frequency=rec.frequency,
        interval_count=rec.interval_count,
        day_of_month=day_of_month,
        start_date=rule_start_date,
        end_date=rec.end_date,
        total_installments=None,
        start_installment=1,
        is_active=True,
        ignore_in_totals=payload.ignore_in_totals,
        notes=notes,
    )
    first_tx = Transaction.objects.create(
        profile_id=profile_id,
        type=payload.type,
        description=description,
        amount_cents=amount_cents,
        date_transaction=date_transaction,
        date_due=date_due,
        date_effective=date_effective,
        is_effective=is_effective,
        account=account,
        destination_account=destination_account,
        credit_card=credit_card,
        invoice=first_invoice,
        category=category,
        recurrence_type=RecurrenceType.FIXED,
        recurrence_rule=rule,
        occurrence_date=rule_start_date,
        is_recurrence_override=False,
        ignore_in_totals=payload.ignore_in_totals,
        notes=notes,
    )
    _replace_transaction_tags([first_tx.id], tag_ids)
    if first_invoice is not None:
        _recompute_invoices({first_invoice.id})
    ensure_materialized(profile_id, rule_start_date)
    return _serialize_transaction(
        _get_transaction_or_404(profile_id, first_tx.id)
    )


def get_transaction(profile_id: int, tx_id: int) -> TransactionOut:
    tx = _get_transaction_or_404(profile_id, tx_id)
    return _serialize_transaction(tx)


def _extract_validated_patch(
    profile_id: int,
    tx: Transaction,
    payload: TransactionPatchIn,
) -> tuple[dict, list[int] | None]:
    raw = payload.model_dump(exclude_unset=True)
    changes: dict = {}
    tag_ids: list[int] | None = None

    if 'description' in raw:
        changes['description'] = _validate_description(raw['description'])

    if 'amount_cents' in raw:
        changes['amount_cents'] = _validate_amount(raw['amount_cents'])

    if 'date_transaction' in raw and raw['date_transaction'] is not None:
        changes['date_transaction'] = raw['date_transaction']

    if 'date_due' in raw and raw['date_due'] is not None:
        changes['date_due'] = raw['date_due']

    if 'notes' in raw:
        changes['notes'] = _clean_notes(raw['notes'])

    if 'ignore_in_totals' in raw and raw['ignore_in_totals'] is not None:
        changes['ignore_in_totals'] = bool(raw['ignore_in_totals'])

    if 'credit_card_id' in raw and raw['credit_card_id'] is not None:
        if tx.type == TransactionType.TRANSFER:
            raise DomainError(
                detail='Transferências não podem usar cartão de crédito.',
                code='CARD_NOT_ALLOWED_ON_TRANSFER',
                status_code=400,
            )
        card = _get_credit_card_or_404(profile_id, raw['credit_card_id'])
        changes['credit_card_id'] = card.id
        changes['account_id'] = None
    elif 'account_id' in raw:
        if raw['account_id'] is None:
            if tx.credit_card_id is None:
                raise DomainError(
                    detail='A conta do lançamento é obrigatória.',
                    code='ACCOUNT_REQUIRED',
                    status_code=400,
                )
        else:
            account = _get_account_or_404(profile_id, raw['account_id'])
            changes['account_id'] = account.id
            if tx.credit_card_id is not None:
                changes['credit_card_id'] = None
                changes['invoice_id'] = None

    new_account_id = changes.get('account_id', tx.account_id)

    new_dest_id = tx.destination_account_id
    if 'destination_account_id' in raw:
        if tx.type == TransactionType.TRANSFER:
            if raw['destination_account_id'] is None:
                raise DomainError(
                    detail='A conta de destino é obrigatória em '
                    'transferências.',
                    code='TRANSFER_ACCOUNTS_REQUIRED',
                    status_code=400,
                )
            dest = _get_account_or_404(
                profile_id,
                raw['destination_account_id'],
            )
            changes['destination_account_id'] = dest.id
            new_dest_id = dest.id
        elif raw['destination_account_id'] is not None:
            raise DomainError(
                detail='Conta de destino só é permitida em transferências.',
                code='DESTINATION_ACCOUNT_NOT_ALLOWED',
                status_code=400,
            )

    if tx.type == TransactionType.TRANSFER and new_account_id == new_dest_id:
        raise DomainError(
            detail='A conta de origem e a conta de destino devem ser '
            'distintas.',
            code='SAME_TRANSFER_ACCOUNT',
            status_code=400,
        )

    if 'category_id' in raw:
        if tx.type in (TransactionType.INCOME, TransactionType.EXPENSE):
            if raw['category_id'] is None:
                raise DomainError(
                    detail='Informe a categoria do lançamento.',
                    code='CATEGORY_REQUIRED',
                    status_code=400,
                )
            category = _get_category_or_404(
                profile_id=profile_id,
                category_id=raw['category_id'],
                expected_type=tx.type,
            )
            changes['category_id'] = category.id
        else:
            changes['category_id'] = None

    if 'tag_ids' in raw and raw['tag_ids'] is not None:
        tag_ids = _validate_tags(profile_id, raw['tag_ids'])

    if 'is_effective' in raw and raw['is_effective'] is not None:
        changes['is_effective'] = raw['is_effective']
    if 'date_effective' in raw:
        changes['date_effective'] = raw['date_effective']

    return changes, tag_ids


def _apply_changes_to_single_tx(tx: Transaction, changes: dict) -> None:
    for field in (
        'description',
        'amount_cents',
        'date_transaction',
        'date_due',
        'account_id',
        'destination_account_id',
        'credit_card_id',
        'invoice_id',
        'category_id',
        'ignore_in_totals',
        'notes',
    ):
        if field in changes:
            setattr(tx, field, changes[field])

    if tx.credit_card_id is not None:
        from apps.cards.models import CreditCard
        from apps.cards.services import allocate_purchase_to_invoice

        card = CreditCard.objects.get(pk=tx.credit_card_id)
        if 'credit_card_id' in changes or 'date_transaction' in changes:
            inv = allocate_purchase_to_invoice(
                card=card,
                purchase_date=tx.date_transaction,
                month_offset=0,
            )
            tx.invoice_id = inv.id
            tx.date_due = inv.due_date
        tx.account_id = None
        tx.is_effective = False
        tx.date_effective = None
        return

    if 'is_effective' in changes:
        tx.is_effective = changes['is_effective']
        if tx.is_effective:
            tx.date_effective = (
                changes.get('date_effective')
                or tx.date_effective
                or tx.date_due
            )
        else:
            tx.date_effective = None
    elif 'date_effective' in changes:
        if tx.is_effective:
            tx.date_effective = changes['date_effective'] or tx.date_due
        else:
            tx.date_effective = None


def _shared_series_fields(changes: dict) -> dict:
    shared_keys = (
        'description',
        'amount_cents',
        'account_id',
        'destination_account_id',
        'category_id',
        'ignore_in_totals',
        'notes',
    )
    return {k: changes[k] for k in shared_keys if k in changes}


def _apply_shared_to_rule(rule: RecurrenceRule, shared: dict) -> None:
    if not shared:
        return
    for key, value in shared.items():
        setattr(rule, key, value)
    rule.save()


@transaction.atomic
def update_transaction(
    profile_id: int,
    tx_id: int,
    payload: TransactionPatchIn,
    scope: RecurrenceScope = 'only_this',
) -> TransactionOut:
    tx = _get_transaction_or_404(profile_id, tx_id)
    _assert_tx_mutable(tx)
    touched_invoice_ids: set[int] = set()
    if tx.invoice_id is not None:
        touched_invoice_ids.add(tx.invoice_id)
    changes, tag_ids = _extract_validated_patch(profile_id, tx, payload)

    if tx.recurrence_rule_id is None or scope == 'only_this':
        _apply_changes_to_single_tx(tx, changes)
        if tx.recurrence_rule_id is not None:
            tx.is_recurrence_override = True
        tx.save()
        if tx.invoice_id is not None:
            touched_invoice_ids.add(tx.invoice_id)
        if tag_ids is not None:
            _replace_transaction_tags([tx.id], tag_ids)
        _recompute_invoices(touched_invoice_ids)
        if 'is_effective' in changes and tx.recurrence_rule_id is not None:
            _sync_loans_for_rules(profile_id, {tx.recurrence_rule_id})
        return _serialize_transaction(
            _get_transaction_or_404(profile_id, tx.id)
        )

    rule = tx.recurrence_rule
    shared = _shared_series_fields(changes)
    now = timezone.now()

    if scope == 'this_and_future':
        if rule.kind == RecurrenceKind.FIXED:
            old_occ_date = tx.occurrence_date or tx.date_due
            has_earlier = old_occ_date > rule.start_date or (
                Transaction.objects.filter(
                    profile_id=profile_id,
                    recurrence_rule_id=rule.id,
                    occurrence_date__lt=old_occ_date,
                ).exists()
            )

            _apply_changes_to_single_tx(tx, changes)
            tx.is_recurrence_override = False

            if has_earlier:
                old_end_date = rule.end_date
                rule.end_date = old_occ_date - timedelta(days=1)
                rule.save(update_fields=['end_date', 'updated_at'])

                new_start = (
                    tx.date_due if 'date_due' in changes else old_occ_date
                )
                new_end = (
                    old_end_date
                    if (old_end_date is None or old_end_date >= new_start)
                    else None
                )
                if 'date_due' in changes:
                    new_day = (
                        new_start.day
                        if rule.frequency
                        in (
                            RecurrenceFrequency.MONTHLY,
                            RecurrenceFrequency.YEARLY,
                        )
                        else None
                    )
                else:
                    new_day = rule.day_of_month
                new_rule = RecurrenceRule.objects.create(
                    profile_id=rule.profile_id,
                    kind=RecurrenceKind.FIXED,
                    transaction_type=rule.transaction_type,
                    description=shared.get('description', rule.description),
                    amount_cents=shared.get('amount_cents', rule.amount_cents),
                    account_id=shared.get('account_id', rule.account_id),
                    destination_account_id=shared.get(
                        'destination_account_id',
                        rule.destination_account_id,
                    ),
                    credit_card_id=rule.credit_card_id,
                    category_id=shared.get('category_id', rule.category_id),
                    frequency=rule.frequency,
                    interval_count=rule.interval_count,
                    day_of_month=new_day,
                    start_date=new_start,
                    end_date=new_end,
                    total_installments=None,
                    start_installment=1,
                    is_active=True,
                    ignore_in_totals=shared.get(
                        'ignore_in_totals',
                        rule.ignore_in_totals,
                    ),
                    notes=shared.get('notes', rule.notes),
                )

                RecurrenceException.objects.filter(
                    recurrence_rule_id=rule.id,
                    occurrence_date__gte=old_occ_date,
                ).update(recurrence_rule_id=new_rule.id)

                future_all_qs = Transaction.objects.filter(
                    profile_id=profile_id,
                    recurrence_rule_id=rule.id,
                    occurrence_date__gt=old_occ_date,
                )
                future_pending_ids = list(
                    future_all_qs.filter(is_effective=False).values_list(
                        'id',
                        flat=True,
                    )
                )
                has_start_collision = future_all_qs.filter(
                    occurrence_date=new_start,
                ).exists()
                future_all_qs.update(
                    recurrence_rule_id=new_rule.id,
                    updated_at=now,
                )

                tx.recurrence_rule = new_rule
                tx.occurrence_date = (
                    old_occ_date if has_start_collision else new_start
                )
                tx.save()

                if shared and future_pending_ids:
                    Transaction.objects.filter(
                        id__in=future_pending_ids
                    ).update(
                        **shared,
                        is_recurrence_override=False,
                        updated_at=now,
                    )
                if tag_ids is not None:
                    _replace_transaction_tags(
                        [tx.id, *future_pending_ids],
                        tag_ids,
                    )
            else:
                _apply_shared_to_rule(rule, shared)
                if 'date_due' in changes:
                    rule.start_date = tx.date_due
                    if rule.frequency in (
                        RecurrenceFrequency.MONTHLY,
                        RecurrenceFrequency.YEARLY,
                    ):
                        rule.day_of_month = tx.date_due.day
                    rule.save(
                        update_fields=[
                            'start_date',
                            'day_of_month',
                            'updated_at',
                        ]
                    )
                    collision = (
                        Transaction.objects.filter(
                            profile_id=profile_id,
                            recurrence_rule_id=rule.id,
                            occurrence_date=tx.date_due,
                        )
                        .exclude(pk=tx.pk)
                        .exists()
                    )
                    if not collision:
                        tx.occurrence_date = tx.date_due
                tx.save()

                future_pending_ids = list(
                    Transaction.objects.filter(
                        profile_id=profile_id,
                        recurrence_rule_id=rule.id,
                        occurrence_date__gt=old_occ_date,
                        is_effective=False,
                    ).values_list('id', flat=True)
                )
                if shared and future_pending_ids:
                    Transaction.objects.filter(
                        id__in=future_pending_ids
                    ).update(
                        **shared,
                        is_recurrence_override=False,
                        updated_at=now,
                    )
                if tag_ids is not None:
                    _replace_transaction_tags(
                        [tx.id, *future_pending_ids],
                        tag_ids,
                    )
        else:
            # Installment this_and_future
            _apply_changes_to_single_tx(tx, changes)
            tx.is_recurrence_override = False
            tx.save()

            if tx.installment_number is not None:
                future_qs = Transaction.objects.filter(
                    profile_id=profile_id,
                    recurrence_rule_id=rule.id,
                    installment_number__gt=tx.installment_number,
                )
            elif tx.occurrence_date is not None:
                future_qs = Transaction.objects.filter(
                    profile_id=profile_id,
                    recurrence_rule_id=rule.id,
                    occurrence_date__gt=tx.occurrence_date,
                )
            else:
                future_qs = Transaction.objects.none()

            future_ids = list(future_qs.values_list('id', flat=True))
            if shared and future_ids:
                Transaction.objects.filter(id__in=future_ids).update(
                    **shared,
                    is_recurrence_override=False,
                    updated_at=now,
                )
            if shared:
                _apply_shared_to_rule(rule, shared)
            if tag_ids is not None:
                _replace_transaction_tags([tx.id, *future_ids], tag_ids)

        touched_invoice_ids.update(
            inv_id
            for inv_id in Transaction.objects.filter(
                recurrence_rule_id=tx.recurrence_rule_id,
                invoice_id__isnull=False,
            ).values_list('invoice_id', flat=True)
        )
        _recompute_invoices(touched_invoice_ids)
        if 'is_effective' in changes and tx.recurrence_rule_id is not None:
            _sync_loans_for_rules(profile_id, {tx.recurrence_rule_id})
        return _serialize_transaction(
            _get_transaction_or_404(profile_id, tx.id)
        )

    # scope == 'all'
    _apply_shared_to_rule(rule, shared)
    _apply_changes_to_single_tx(tx, changes)
    tx.is_recurrence_override = False
    tx.save()

    other_qs = Transaction.objects.filter(
        profile_id=profile_id,
        recurrence_rule_id=rule.id,
    ).exclude(pk=tx.id)
    other_ids = list(other_qs.values_list('id', flat=True))
    if shared and other_ids:
        Transaction.objects.filter(id__in=other_ids).update(
            **shared,
            is_recurrence_override=False,
            updated_at=now,
        )
    if tag_ids is not None:
        _replace_transaction_tags([tx.id, *other_ids], tag_ids)

    touched_invoice_ids.update(
        inv_id
        for inv_id in Transaction.objects.filter(
            recurrence_rule_id=rule.id,
            invoice_id__isnull=False,
        ).values_list('invoice_id', flat=True)
    )
    _recompute_invoices(touched_invoice_ids)
    if 'is_effective' in changes and rule.id is not None:
        _sync_loans_for_rules(profile_id, {rule.id})
    return _serialize_transaction(_get_transaction_or_404(profile_id, tx.id))


def delete_transaction(
    profile_id: int,
    tx_id: int,
    scope: RecurrenceScope = 'only_this',
) -> None:
    attachment_paths: list[str] = []

    with transaction.atomic():
        tx = (
            Transaction.objects.select_related('recurrence_rule', 'invoice')
            .filter(pk=tx_id, profile_id=profile_id)
            .first()
        )
        if tx is None:
            raise DomainError(
                detail='Lançamento não encontrado.',
                code='TRANSACTION_NOT_FOUND',
                status_code=404,
            )
        _assert_tx_mutable(tx)

        touched_invoice_ids: set[int] = set()
        if tx.invoice_id is not None:
            touched_invoice_ids.add(tx.invoice_id)
        touched_rule_id = tx.recurrence_rule_id

        if tx.recurrence_rule_id is None or scope == 'only_this':
            if (
                tx.recurrence_rule_id is not None
                and tx.recurrence_rule is not None
                and tx.recurrence_rule.kind == RecurrenceKind.FIXED
                and tx.occurrence_date is not None
            ):
                RecurrenceException.objects.get_or_create(
                    recurrence_rule_id=tx.recurrence_rule_id,
                    occurrence_date=tx.occurrence_date,
                    defaults={'reason': 'deleted_occurrence'},
                )
            if tx.attachment_path:
                attachment_paths.append(tx.attachment_path)
            tx.delete()
        elif scope == 'this_and_future':
            rule = tx.recurrence_rule
            if tx.occurrence_date is not None:
                target_qs = Transaction.objects.filter(
                    profile_id=profile_id,
                    recurrence_rule_id=rule.id,
                    occurrence_date__gte=tx.occurrence_date,
                )
            elif tx.installment_number is not None:
                target_qs = Transaction.objects.filter(
                    profile_id=profile_id,
                    recurrence_rule_id=rule.id,
                    installment_number__gte=tx.installment_number,
                )
            else:
                target_qs = Transaction.objects.filter(pk=tx.pk)

            touched_invoice_ids.update(
                inv_id
                for inv_id in target_qs.values_list('invoice_id', flat=True)
                if inv_id is not None
            )
            attachment_paths.extend(
                path
                for path in target_qs.values_list('attachment_path', flat=True)
                if path
            )
            target_qs.delete()

            if rule.kind == RecurrenceKind.FIXED:
                cutoff = tx.occurrence_date or tx.date_due
                RecurrenceException.objects.filter(
                    recurrence_rule_id=rule.id,
                    occurrence_date__gte=cutoff,
                ).delete()
                if cutoff > rule.start_date:
                    rule.end_date = cutoff - timedelta(days=1)
                    rule.save(update_fields=['end_date', 'updated_at'])
                else:
                    rule.is_active = False
                    rule.save(update_fields=['is_active', 'updated_at'])
            elif not Transaction.objects.filter(
                recurrence_rule_id=rule.id
            ).exists():
                rule.is_active = False
                rule.save(update_fields=['is_active', 'updated_at'])
        else:
            # scope == 'all'
            rule = tx.recurrence_rule
            target_qs = Transaction.objects.filter(
                profile_id=profile_id,
                recurrence_rule_id=rule.id,
            )
            touched_invoice_ids.update(
                inv_id
                for inv_id in target_qs.values_list('invoice_id', flat=True)
                if inv_id is not None
            )
            attachment_paths.extend(
                path
                for path in target_qs.values_list('attachment_path', flat=True)
                if path
            )
            target_qs.delete()
            rule.delete()

        _recompute_invoices(touched_invoice_ids)
        if touched_rule_id is not None and scope != 'all':
            _sync_loans_for_rules(profile_id, {touched_rule_id})

    for rel_path in attachment_paths:
        delete_attachment_file(rel_path)


@transaction.atomic
def toggle_effective(
    profile_id: int,
    tx_id: int,
    payload: ToggleEffectiveIn | None = None,
) -> TransactionOut:
    tx = _get_transaction_or_404(profile_id, tx_id)
    if (
        tx.credit_card_id is not None
        or tx.type == TransactionType.INVOICE_PAYMENT
    ):
        raise DomainError(
            detail=(
                'A efetivação de lançamentos de cartão é controlada pelo '
                'pagamento da fatura.'
            ),
            code='CARD_EFFECTIVE_MANAGED_BY_INVOICE',
            status_code=400,
        )
    if payload is None:
        target_effective = not tx.is_effective
        explicit_date = None
    else:
        target_effective = payload.is_effective
        explicit_date = payload.date_effective

    tx.is_effective = target_effective
    if target_effective:
        tx.date_effective = explicit_date or tx.date_due
    else:
        tx.date_effective = None
    tx.save(update_fields=['is_effective', 'date_effective', 'updated_at'])
    if tx.recurrence_rule_id is not None:
        _sync_loans_for_rules(profile_id, {tx.recurrence_rule_id})
    return _serialize_transaction(_get_transaction_or_404(profile_id, tx.id))


@transaction.atomic
def batch_effective(
    profile_id: int,
    payload: BatchEffectiveIn,
) -> list[TransactionOut]:
    unique_ids = list(dict.fromkeys(payload.transaction_ids))
    if not unique_ids:
        raise DomainError(
            detail='Informe ao menos um lançamento para efetivação em lote.',
            code='EMPTY_TRANSACTION_IDS',
            status_code=400,
        )

    txs = list(_base_tx_queryset(profile_id).filter(id__in=unique_ids))
    if len(txs) != len(unique_ids):
        raise DomainError(
            detail='Um ou mais lançamentos não foram encontrados neste '
            'perfil.',
            code='TRANSACTION_NOT_FOUND',
            status_code=404,
        )

    now = timezone.now()
    touched_rule_ids: set[int] = set()
    for tx in txs:
        tx.is_effective = payload.is_effective
        if payload.is_effective:
            tx.date_effective = payload.date_effective or tx.date_due
        else:
            tx.date_effective = None
        tx.updated_at = now
        if tx.recurrence_rule_id is not None:
            touched_rule_ids.add(tx.recurrence_rule_id)

    Transaction.objects.bulk_update(
        txs,
        ['is_effective', 'date_effective', 'updated_at'],
    )
    _sync_loans_for_rules(profile_id, touched_rule_ids)
    by_id = {tx.id: tx for tx in txs}
    return [_serialize_transaction(by_id[tx_id]) for tx_id in unique_ids]


@transaction.atomic
def batch_update_transactions(
    profile_id: int,
    payload: TransactionBatchUpdateIn,
) -> TransactionBatchResultOut:
    unique_ids = list(dict.fromkeys(payload.transaction_ids))
    if not unique_ids:
        raise DomainError(
            detail='Informe ao menos um lançamento para atualização em lote.',
            code='EMPTY_TRANSACTION_IDS',
            status_code=400,
        )

    if payload.clear_category and payload.category_id is not None:
        raise DomainError(
            detail='Informe category_id ou clear_category, não ambos.',
            code='CONFLICTING_CATEGORY_UPDATE',
            status_code=400,
        )

    txs = list(
        Transaction.objects.filter(
            profile_id=profile_id,
            id__in=unique_ids,
        ).select_related('invoice', 'recurrence_rule')
    )
    if len(txs) != len(unique_ids):
        raise DomainError(
            detail=(
                'Um ou mais lançamentos não foram encontrados neste perfil.'
            ),
            code='TRANSACTION_NOT_FOUND',
            status_code=404,
        )

    for tx in txs:
        if tx.type == TransactionType.INVOICE_PAYMENT:
            raise DomainError(
                detail=(
                    'Pagamentos de fatura não podem ser alterados em lote. '
                    'Gerencie o pagamento diretamente na fatura do cartão.'
                ),
                code='INVOICE_PAYMENT_LOCKED',
                status_code=409,
            )
        if (
            tx.invoice_id is not None
            and tx.invoice is not None
            and tx.invoice.status in ('closed', 'paid')
        ):
            raise DomainError(
                detail=(
                    'Não é possível alterar lançamentos pertencentes a uma '
                    'fatura fechada ou paga. Reabra a fatura antes de editar.'
                ),
                code='INVOICE_LOCKED',
                status_code=409,
            )

    target_category: Category | None = None
    if payload.category_id is not None:
        target_category = Category.objects.filter(
            pk=payload.category_id,
            profile_id=profile_id,
        ).first()
        if target_category is None:
            raise DomainError(
                detail='Categoria não encontrada neste perfil.',
                code='CATEGORY_NOT_FOUND',
                status_code=404,
            )
        if target_category.is_archived:
            raise DomainError(
                detail='Não é possível atribuir uma categoria arquivada.',
                code='CATEGORY_ARCHIVED',
                status_code=400,
            )
        for tx in txs:
            if tx.type == TransactionType.TRANSFER:
                raise DomainError(
                    detail=(
                        'Transferências não podem receber categoria de '
                        'receita ou despesa.'
                    ),
                    code='CATEGORY_NOT_ALLOWED_ON_TRANSFER',
                    status_code=400,
                )
            if tx.type != target_category.type:
                raise DomainError(
                    detail=(
                        'A categoria selecionada não é compatível com o tipo '
                        'de um ou mais lançamentos selecionados.'
                    ),
                    code='CATEGORY_TYPE_MISMATCH',
                    status_code=400,
                )

    validated_tag_ids = (
        _validate_tags(profile_id, payload.add_tag_ids)
        if payload.add_tag_ids
        else []
    )

    update_fields: list[str] = []
    if target_category is not None:
        for tx in txs:
            tx.category_id = target_category.id
        update_fields.append('category_id')
    elif payload.clear_category:
        for tx in txs:
            tx.category_id = None
        update_fields.append('category_id')

    if payload.ignore_in_totals is not None:
        flag = bool(payload.ignore_in_totals)
        for tx in txs:
            tx.ignore_in_totals = flag
        update_fields.append('ignore_in_totals')

    now = timezone.now()
    if update_fields:
        for tx in txs:
            if tx.recurrence_rule_id is not None:
                tx.is_recurrence_override = True
            tx.updated_at = now
        update_fields.extend(['is_recurrence_override', 'updated_at'])
        Transaction.objects.bulk_update(txs, update_fields)
    elif validated_tag_ids:
        Transaction.objects.filter(
            profile_id=profile_id,
            id__in=unique_ids,
        ).update(updated_at=now)

    if validated_tag_ids:
        links = [
            TransactionTag(transaction_id=tx.id, tag_id=tag_id)
            for tx in txs
            for tag_id in validated_tag_ids
        ]
        TransactionTag.objects.bulk_create(links, ignore_conflicts=True)

    return TransactionBatchResultOut(
        affected_count=len(unique_ids),
        transaction_ids=unique_ids,
    )


def batch_delete_transactions(
    profile_id: int,
    payload: TransactionBatchDeleteIn,
) -> TransactionBatchResultOut:
    unique_ids = list(dict.fromkeys(payload.transaction_ids))
    if not unique_ids:
        raise DomainError(
            detail='Informe ao menos um lançamento para exclusão em lote.',
            code='EMPTY_TRANSACTION_IDS',
            status_code=400,
        )

    attachment_paths: list[str] = []

    with transaction.atomic():
        txs = list(
            Transaction.objects.filter(
                profile_id=profile_id,
                id__in=unique_ids,
            ).select_related('invoice', 'recurrence_rule')
        )
        if len(txs) != len(unique_ids):
            raise DomainError(
                detail=(
                    'Um ou mais lançamentos não foram encontrados neste '
                    'perfil.'
                ),
                code='TRANSACTION_NOT_FOUND',
                status_code=404,
            )

        from apps.cards.models import InvoicePayment

        linked_payment_tx_ids = set(
            InvoicePayment.objects.filter(
                transaction_id__in=unique_ids,
            ).values_list('transaction_id', flat=True)
        )

        for tx in txs:
            if (
                tx.type == TransactionType.INVOICE_PAYMENT
                or tx.id in linked_payment_tx_ids
            ):
                raise DomainError(
                    detail=(
                        'Um ou mais lançamentos selecionados são pagamentos '
                        'de fatura. Reabra ou estorne o pagamento '
                        'diretamente na fatura do cartão.'
                    ),
                    code='INVOICE_PAYMENT_LOCKED',
                    status_code=409,
                )
            if (
                tx.invoice_id is not None
                and tx.invoice is not None
                and tx.invoice.status in ('closed', 'paid')
            ):
                raise DomainError(
                    detail=(
                        'Não é possível excluir lançamentos pertencentes a '
                        'uma fatura fechada ou paga. Reabra a fatura antes '
                        'de excluir.'
                    ),
                    code='INVOICE_LOCKED',
                    status_code=409,
                )

        touched_invoice_ids: set[int] = set()
        touched_rule_ids: set[int] = set()
        exceptions_to_create: list[RecurrenceException] = []

        for tx in txs:
            if tx.invoice_id is not None:
                touched_invoice_ids.add(tx.invoice_id)
            if tx.recurrence_rule_id is not None:
                touched_rule_ids.add(tx.recurrence_rule_id)
            if tx.attachment_path:
                attachment_paths.append(tx.attachment_path)
            if (
                tx.recurrence_rule_id is not None
                and tx.recurrence_rule is not None
                and tx.recurrence_rule.kind == RecurrenceKind.FIXED
                and tx.occurrence_date is not None
            ):
                exceptions_to_create.append(
                    RecurrenceException(
                        recurrence_rule_id=tx.recurrence_rule_id,
                        occurrence_date=tx.occurrence_date,
                        reason='deleted_occurrence',
                    )
                )

        if exceptions_to_create:
            RecurrenceException.objects.bulk_create(
                exceptions_to_create,
                ignore_conflicts=True,
            )

        Transaction.objects.filter(
            profile_id=profile_id,
            id__in=unique_ids,
        ).delete()

        _recompute_invoices(touched_invoice_ids)
        _sync_loans_for_rules(profile_id, touched_rule_ids)

    for rel_path in attachment_paths:
        delete_attachment_file(rel_path)

    return TransactionBatchResultOut(
        affected_count=len(unique_ids),
        transaction_ids=unique_ids,
    )


def _resolve_date_bounds(
    year: int | None,
    month: int | None,
    date_start: date | None,
    date_end: date | None,
) -> tuple[date | None, date | None, date]:
    today = timezone.localdate()
    current_month_end = date(
        today.year,
        today.month,
        calendar.monthrange(today.year, today.month)[1],
    )

    if date_start is not None or date_end is not None:
        if (
            date_start is not None
            and date_end is not None
            and date_end < date_start
        ):
            raise DomainError(
                detail='A data final não pode ser anterior à data inicial.',
                code='INVALID_DATE_RANGE',
                status_code=400,
            )
        materialize_until = date_end or max(
            date_start or current_month_end,
            current_month_end,
        )
        return date_start, date_end, materialize_until

    if year is not None or month is not None:
        resolved_year = today.year if year is None else year
        resolved_month = today.month if month is None else month
        if not (2000 <= resolved_year <= 2100) or not (
            1 <= resolved_month <= 12
        ):
            raise DomainError(
                detail='Período informado inválido.',
                code='INVALID_PERIOD',
                status_code=400,
            )
        last_day = calendar.monthrange(resolved_year, resolved_month)[1]
        start = date(resolved_year, resolved_month, 1)
        end = date(resolved_year, resolved_month, last_day)
        return start, end, end

    return None, None, current_month_end


def list_transactions(
    profile_id: int,
    year: int | None = None,
    month: int | None = None,
    date_start: date | None = None,
    date_end: date | None = None,
    date_reference: DateReference = 'due',
    tx_type: TxType | None = None,
    status: TransactionStatusFilter = 'all',
    recurrence_type: RecurrenceTypeLiteral | None = None,
    account_id: int | None = None,
    credit_card_id: int | None = None,
    invoice_id: int | None = None,
    category_id: int | None = None,
    tag_ids: list[int] | None = None,
    debit_only: bool = False,
    credit_only: bool = False,
    search: str | None = None,
    sort_by: TransactionSortBy = 'date_due_asc',
    page: int = 1,
    page_size: int = 50,
) -> TransactionListOut:
    if page < 1 or not (1 <= page_size <= 200):
        raise DomainError(
            detail='Parâmetros de paginação inválidos.',
            code='INVALID_PAGINATION',
            status_code=400,
        )

    resolved_start, resolved_end, materialize_until = _resolve_date_bounds(
        year=year,
        month=month,
        date_start=date_start,
        date_end=date_end,
    )
    ensure_materialized(profile_id, materialize_until)

    qs = Transaction.objects.filter(profile_id=profile_id)

    if resolved_start is not None or resolved_end is not None:
        if date_reference == 'transaction':
            if resolved_start is not None:
                qs = qs.filter(date_transaction__gte=resolved_start)
            if resolved_end is not None:
                qs = qs.filter(date_transaction__lte=resolved_end)
        elif date_reference == 'effective':
            qs = qs.annotate(
                effective_ref_date=Coalesce('date_effective', 'date_due')
            )
            if resolved_start is not None:
                qs = qs.filter(effective_ref_date__gte=resolved_start)
            if resolved_end is not None:
                qs = qs.filter(effective_ref_date__lte=resolved_end)
        else:
            if resolved_start is not None:
                qs = qs.filter(date_due__gte=resolved_start)
            if resolved_end is not None:
                qs = qs.filter(date_due__lte=resolved_end)

    if tx_type is not None:
        qs = qs.filter(type=tx_type)

    if status == 'effective':
        qs = qs.filter(is_effective=True)
    elif status == 'pending':
        qs = qs.filter(is_effective=False)

    if recurrence_type is not None:
        qs = qs.filter(recurrence_type=recurrence_type)

    if account_id is not None:
        qs = qs.filter(
            Q(account_id=account_id) | Q(destination_account_id=account_id)
        )

    if credit_card_id is not None:
        qs = qs.filter(credit_card_id=credit_card_id)

    if invoice_id is not None:
        qs = qs.filter(invoice_id=invoice_id)

    if debit_only:
        qs = qs.filter(credit_card_id__isnull=True)

    if credit_only:
        qs = qs.filter(credit_card__isnull=False)

    if category_id is not None:
        qs = qs.filter(
            Q(category_id=category_id) | Q(category__parent_id=category_id)
        )

    if tag_ids:
        qs = qs.filter(
            Exists(
                TransactionTag.objects.filter(
                    transaction_id=OuterRef('pk'),
                    tag_id__in=tag_ids,
                )
            )
        )

    if search:
        term = search.strip()
        if term:
            qs = qs.filter(
                Q(description__icontains=term)
                | Q(notes__icontains=term)
                | Q(category__name__icontains=term)
                | Q(account__name__icontains=term)
                | Q(destination_account__name__icontains=term)
                | Q(credit_card__name__icontains=term)
            )

    agg = qs.aggregate(
        income_effective_cents=Coalesce(
            Sum(
                'amount_cents',
                filter=Q(
                    type=TransactionType.INCOME,
                    is_effective=True,
                    ignore_in_totals=False,
                ),
            ),
            Value(0),
        ),
        income_pending_cents=Coalesce(
            Sum(
                'amount_cents',
                filter=Q(
                    type=TransactionType.INCOME,
                    is_effective=False,
                    ignore_in_totals=False,
                ),
            ),
            Value(0),
        ),
        expense_effective_cents=Coalesce(
            Sum(
                'amount_cents',
                filter=Q(
                    type=TransactionType.EXPENSE,
                    is_effective=True,
                    ignore_in_totals=False,
                ),
            ),
            Value(0),
        ),
        expense_pending_cents=Coalesce(
            Sum(
                'amount_cents',
                filter=Q(
                    type=TransactionType.EXPENSE,
                    is_effective=False,
                    ignore_in_totals=False,
                ),
            ),
            Value(0),
        ),
    )

    income_eff = int(agg['income_effective_cents'])
    income_pend = int(agg['income_pending_cents'])
    expense_eff = int(agg['expense_effective_cents'])
    expense_pend = int(agg['expense_pending_cents'])
    summary = TransactionListSummaryOut(
        income_effective_cents=income_eff,
        income_pending_cents=income_pend,
        expense_effective_cents=expense_eff,
        expense_pending_cents=expense_pend,
        net_effective_cents=income_eff - expense_eff,
        net_projected_cents=(income_eff + income_pend)
        - (expense_eff + expense_pend),
    )

    total = qs.count()
    ordering = SORT_MAPPING.get(sort_by, SORT_MAPPING['date_due_asc'])
    offset = (page - 1) * page_size
    page_items = list(
        qs.select_related(
            'account',
            'destination_account',
            'credit_card',
            'category',
            'category__parent',
        )
        .prefetch_related('tags')
        .order_by(*ordering)[offset : offset + page_size]
    )

    return TransactionListOut(
        items=[_serialize_transaction(tx) for tx in page_items],
        total=total,
        page=page,
        page_size=page_size,
        summary=summary,
    )


def upload_attachment(
    profile_id: int,
    tx_id: int,
    uploaded_file: UploadedFile,
) -> TransactionOut:
    tx = _get_transaction_or_404(profile_id, tx_id)
    previous_path = tx.attachment_path
    new_path = save_attachment(
        profile_id=profile_id,
        uploaded_file=uploaded_file,
        ref_date=tx.date_transaction,
    )
    try:
        tx.attachment_path = new_path
        tx.save(update_fields=['attachment_path', 'updated_at'])
    except Exception:
        delete_attachment_file(new_path)
        raise

    if previous_path and previous_path != new_path:
        delete_attachment_file(previous_path)

    return _serialize_transaction(_get_transaction_or_404(profile_id, tx.id))


def download_attachment(profile_id: int, tx_id: int) -> FileResponse:
    tx = _get_transaction_or_404(profile_id, tx_id)
    if not tx.attachment_path:
        raise DomainError(
            detail='Este lançamento não possui comprovante anexado.',
            code='ATTACHMENT_NOT_FOUND',
            status_code=404,
        )
    return build_attachment_response(tx.attachment_path)


def delete_attachment(profile_id: int, tx_id: int) -> None:
    tx = _get_transaction_or_404(profile_id, tx_id)
    previous_path = tx.attachment_path
    if not previous_path:
        return
    tx.attachment_path = None
    tx.save(update_fields=['attachment_path', 'updated_at'])
    delete_attachment_file(previous_path)
