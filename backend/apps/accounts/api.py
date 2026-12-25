from core.context import resolve_profile_id
from ninja import Router, Status

from apps.accounts import services
from apps.accounts.schemas import (
    AccountIn,
    AccountPatchIn,
    AccountReorderIn,
    AccountsListOut,
    AccountSummaryOut,
    AdjustBalanceIn,
)

router = Router(tags=['Accounts'])


@router.get('', response=AccountsListOut)
def list_accounts(
    request,
    year: int | None = None,
    month: int | None = None,
    search: str | None = None,
    include_archived: bool = False,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.list_accounts(
        profile_id=resolved_profile_id,
        year=year,
        month=month,
        search=search,
        include_archived=include_archived,
    )


@router.post('', response={201: AccountSummaryOut})
def create_account(
    request,
    payload: AccountIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    account = services.create_account(
        profile_id=resolved_profile_id,
        payload=payload,
    )
    return Status(201, account)


@router.patch('/reorder', response=list[AccountSummaryOut])
def reorder_accounts(
    request,
    payload: AccountReorderIn,
    year: int | None = None,
    month: int | None = None,
    include_archived: bool = False,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    reordered = services.reorder_accounts(
        profile_id=resolved_profile_id,
        payload=payload,
        year=year,
        month=month,
        include_archived=include_archived,
    )
    return Status(200, reordered)


@router.get('/{account_id}', response=AccountSummaryOut)
def get_account(
    request,
    account_id: int,
    year: int | None = None,
    month: int | None = None,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.get_account_summary(
        profile_id=resolved_profile_id,
        account_id=account_id,
        year=year,
        month=month,
    )


@router.patch('/{account_id}', response=AccountSummaryOut)
def update_account(
    request,
    account_id: int,
    payload: AccountPatchIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.update_account(
        profile_id=resolved_profile_id,
        account_id=account_id,
        payload=payload,
    )


@router.post('/{account_id}/archive', response=AccountSummaryOut)
def archive_account(
    request,
    account_id: int,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.toggle_archive_account(
        profile_id=resolved_profile_id,
        account_id=account_id,
    )


@router.post('/{account_id}/adjust-balance', response=AccountSummaryOut)
def adjust_account_balance(
    request,
    account_id: int,
    payload: AdjustBalanceIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.adjust_account_balance(
        profile_id=resolved_profile_id,
        account_id=account_id,
        payload=payload,
    )
