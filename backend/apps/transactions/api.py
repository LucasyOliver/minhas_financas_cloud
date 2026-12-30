from datetime import date

from core.context import resolve_profile_id
from core.exceptions import DomainError
from django.http import HttpRequest
from ninja import File, Query, Router, Status, UploadedFile

from apps.transactions import services
from apps.transactions.schemas import (
    BatchEffectiveIn,
    DateReference,
    RecurrenceScope,
    RecurrenceTypeLiteral,
    ToggleEffectiveIn,
    TransactionBatchDeleteIn,
    TransactionBatchResultOut,
    TransactionBatchUpdateIn,
    TransactionCreateIn,
    TransactionListOut,
    TransactionOut,
    TransactionPatchIn,
    TransactionSortBy,
    TransactionStatusFilter,
    TxType,
)

router = Router(tags=['Transactions'])


def _parse_tag_ids(raw_tag_ids: list[str] | None) -> list[int] | None:
    if not raw_tag_ids:
        return None
    parsed: list[int] = []
    for raw_item in raw_tag_ids:
        for piece in raw_item.split(','):
            cleaned = piece.strip()
            if not cleaned:
                continue
            try:
                parsed.append(int(cleaned))
            except ValueError as exc:
                raise DomainError(
                    detail='Parâmetro tag_ids inválido.',
                    code='INVALID_TAG_IDS',
                    status_code=400,
                ) from exc
    return parsed or None


@router.get('', response=TransactionListOut)
def list_transactions(
    request: HttpRequest,
    year: int | None = None,
    month: int | None = None,
    date_start: date | None = None,
    date_end: date | None = None,
    date_reference: DateReference = 'due',
    type: TxType | None = None,
    status: TransactionStatusFilter = 'all',
    recurrence_type: RecurrenceTypeLiteral | None = None,
    account_id: int | None = None,
    credit_card_id: int | None = None,
    invoice_id: int | None = None,
    category_id: int | None = None,
    tag_ids: list[str] | None = Query(None),
    debit_only: bool = False,
    credit_only: bool = False,
    search: str | None = None,
    sort_by: TransactionSortBy = 'date_due_asc',
    page: int = 1,
    page_size: int = 50,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    parsed_tag_ids = _parse_tag_ids(tag_ids)
    return services.list_transactions(
        profile_id=resolved_profile_id,
        year=year,
        month=month,
        date_start=date_start,
        date_end=date_end,
        date_reference=date_reference,
        tx_type=type,
        status=status,
        recurrence_type=recurrence_type,
        account_id=account_id,
        credit_card_id=credit_card_id,
        invoice_id=invoice_id,
        category_id=category_id,
        tag_ids=parsed_tag_ids,
        debit_only=debit_only,
        credit_only=credit_only,
        search=search,
        sort_by=sort_by,
        page=page,
        page_size=page_size,
    )


@router.post('', response={201: TransactionOut})
def create_transaction(
    request: HttpRequest,
    payload: TransactionCreateIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    created = services.create_transaction(
        profile_id=resolved_profile_id,
        payload=payload,
    )
    return Status(201, created)


@router.post('/batch-effective', response=list[TransactionOut])
def batch_effective(
    request: HttpRequest,
    payload: BatchEffectiveIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.batch_effective(
        profile_id=resolved_profile_id,
        payload=payload,
    )


@router.post('/batch-update', response=TransactionBatchResultOut)
def batch_update(
    request: HttpRequest,
    payload: TransactionBatchUpdateIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.batch_update_transactions(
        profile_id=resolved_profile_id,
        payload=payload,
    )


@router.post('/batch-delete', response=TransactionBatchResultOut)
def batch_delete(
    request: HttpRequest,
    payload: TransactionBatchDeleteIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.batch_delete_transactions(
        profile_id=resolved_profile_id,
        payload=payload,
    )


@router.get('/{tx_id}', response=TransactionOut)
def get_transaction(
    request: HttpRequest,
    tx_id: int,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.get_transaction(
        profile_id=resolved_profile_id,
        tx_id=tx_id,
    )


@router.patch('/{tx_id}', response=TransactionOut)
def update_transaction(
    request: HttpRequest,
    tx_id: int,
    payload: TransactionPatchIn,
    scope: RecurrenceScope = 'only_this',
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.update_transaction(
        profile_id=resolved_profile_id,
        tx_id=tx_id,
        payload=payload,
        scope=scope,
    )


@router.delete('/{tx_id}', response={204: None})
def delete_transaction(
    request: HttpRequest,
    tx_id: int,
    scope: RecurrenceScope = 'only_this',
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    services.delete_transaction(
        profile_id=resolved_profile_id,
        tx_id=tx_id,
        scope=scope,
    )
    return Status(204, None)


@router.post('/{tx_id}/toggle-effective', response=TransactionOut)
def toggle_effective(
    request: HttpRequest,
    tx_id: int,
    payload: ToggleEffectiveIn | None = None,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.toggle_effective(
        profile_id=resolved_profile_id,
        tx_id=tx_id,
        payload=payload,
    )


@router.post('/{tx_id}/attachment', response=TransactionOut)
def upload_attachment(
    request: HttpRequest,
    tx_id: int,
    file: UploadedFile = File(...),
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.upload_attachment(
        profile_id=resolved_profile_id,
        tx_id=tx_id,
        uploaded_file=file,
    )


@router.get('/{tx_id}/attachment')
def download_attachment(
    request: HttpRequest,
    tx_id: int,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.download_attachment(
        profile_id=resolved_profile_id,
        tx_id=tx_id,
    )


@router.delete('/{tx_id}/attachment', response={204: None})
def delete_attachment(
    request: HttpRequest,
    tx_id: int,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    services.delete_attachment(
        profile_id=resolved_profile_id,
        tx_id=tx_id,
    )
    return Status(204, None)
