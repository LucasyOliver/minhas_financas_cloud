from core.context import resolve_profile_id
from django.http import HttpRequest
from ninja import Router, Status

from apps.loans import services
from apps.loans.schemas import (
    LoanCreateIn,
    LoanDetailOut,
    LoanDirectionFilter,
    LoanInstallmentToggleIn,
    LoanOut,
    LoanPatchIn,
    LoanPaymentIn,
    LoanPaymentResultOut,
    LoansListOut,
    LoanStatusFilter,
    LoanStatusIn,
)

router = Router(tags=['Loans'])


@router.get('', response=LoansListOut)
def list_loans(
    request: HttpRequest,
    direction: LoanDirectionFilter = 'all',
    status: LoanStatusFilter = 'open',
    search: str | None = None,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.list_loans(
        profile_id=resolved_profile_id,
        direction=direction,
        status=status,
        search=search,
    )


@router.post('', response={201: LoanOut})
def create_loan(
    request: HttpRequest,
    payload: LoanCreateIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    loan = services.create_loan(
        profile_id=resolved_profile_id,
        payload=payload,
    )
    return Status(201, loan)


@router.get('/{loan_id}', response=LoanDetailOut)
def get_loan_detail(
    request: HttpRequest,
    loan_id: int,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.get_loan_detail(
        profile_id=resolved_profile_id,
        loan_id=loan_id,
    )


@router.patch('/{loan_id}', response=LoanOut)
def update_loan(
    request: HttpRequest,
    loan_id: int,
    payload: LoanPatchIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.update_loan(
        profile_id=resolved_profile_id,
        loan_id=loan_id,
        payload=payload,
    )


@router.delete('/{loan_id}', response={204: None})
def delete_loan(
    request: HttpRequest,
    loan_id: int,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    services.delete_loan(
        profile_id=resolved_profile_id,
        loan_id=loan_id,
    )
    return Status(204, None)


@router.post('/{loan_id}/status', response=LoanOut)
def update_loan_status(
    request: HttpRequest,
    loan_id: int,
    payload: LoanStatusIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.update_loan_status(
        profile_id=resolved_profile_id,
        loan_id=loan_id,
        payload=payload,
    )


@router.post(
    '/{loan_id}/installments/{transaction_id}/toggle-effective',
    response=LoanDetailOut,
)
def toggle_loan_installment_effective(
    request: HttpRequest,
    loan_id: int,
    transaction_id: int,
    payload: LoanInstallmentToggleIn | None = None,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.toggle_loan_installment_effective(
        profile_id=resolved_profile_id,
        loan_id=loan_id,
        transaction_id=transaction_id,
        payload=payload,
    )


@router.post(
    '/{loan_id}/payments',
    response={201: LoanPaymentResultOut},
)
def create_loan_payment(
    request: HttpRequest,
    loan_id: int,
    payload: LoanPaymentIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    result = services.create_loan_payment(
        profile_id=resolved_profile_id,
        loan_id=loan_id,
        payload=payload,
    )
    return Status(201, result)


@router.delete(
    '/{loan_id}/payments/{payment_id}',
    response=LoanOut,
)
def delete_loan_payment(
    request: HttpRequest,
    loan_id: int,
    payment_id: int,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.delete_loan_payment(
        profile_id=resolved_profile_id,
        loan_id=loan_id,
        payment_id=payment_id,
    )
