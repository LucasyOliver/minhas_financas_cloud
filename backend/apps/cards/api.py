from core.context import resolve_profile_id
from django.http import HttpRequest
from ninja import Router, Status

from apps.cards import services
from apps.cards.schemas import (
    CardOverviewOut,
    CardsListOut,
    CreditCardIn,
    CreditCardPatchIn,
    InvoiceDetailOut,
    InvoicePaymentIn,
)

router = Router(tags=['Cards'])


@router.get('', response=CardsListOut)
def list_cards(
    request: HttpRequest,
    year: int | None = None,
    month: int | None = None,
    include_archived: bool = False,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.list_cards(
        profile_id=resolved_profile_id,
        year=year,
        month=month,
        include_archived=include_archived,
    )


@router.post('', response={201: CardOverviewOut})
def create_card(
    request: HttpRequest,
    payload: CreditCardIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    card = services.create_card(
        profile_id=resolved_profile_id,
        payload=payload,
    )
    return Status(201, card)


@router.post(
    '/invoices/{invoice_id}/payments',
    response=InvoiceDetailOut,
)
def register_invoice_payment(
    request: HttpRequest,
    invoice_id: int,
    payload: InvoicePaymentIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.register_invoice_payment(
        profile_id=resolved_profile_id,
        invoice_id=invoice_id,
        payload=payload,
    )


@router.post(
    '/invoices/{invoice_id}/reopen',
    response=InvoiceDetailOut,
)
def reopen_invoice(
    request: HttpRequest,
    invoice_id: int,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.reopen_invoice(
        profile_id=resolved_profile_id,
        invoice_id=invoice_id,
    )


@router.post(
    '/invoices/{invoice_id}/close',
    response=InvoiceDetailOut,
)
def close_invoice(
    request: HttpRequest,
    invoice_id: int,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.close_invoice(
        profile_id=resolved_profile_id,
        invoice_id=invoice_id,
    )


@router.patch('/{card_id}', response=CardOverviewOut)
def update_card(
    request: HttpRequest,
    card_id: int,
    payload: CreditCardPatchIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.update_card(
        profile_id=resolved_profile_id,
        card_id=card_id,
        payload=payload,
    )


@router.post('/{card_id}/archive', response=CardOverviewOut)
def archive_card(
    request: HttpRequest,
    card_id: int,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.toggle_archive_card(
        profile_id=resolved_profile_id,
        card_id=card_id,
    )


@router.get(
    '/{card_id}/invoices/{year}/{month}',
    response=InvoiceDetailOut,
)
def get_invoice_detail(
    request: HttpRequest,
    card_id: int,
    year: int,
    month: int,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.get_invoice_detail(
        profile_id=resolved_profile_id,
        card_id=card_id,
        year=year,
        month=month,
    )
