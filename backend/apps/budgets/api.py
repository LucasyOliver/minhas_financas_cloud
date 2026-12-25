from core.context import resolve_profile_id
from django.http import HttpRequest
from ninja import Router, Status

from apps.budgets import services
from apps.budgets.schemas import (
    BudgetArchiveIn,
    BudgetEvaluatedOut,
    BudgetIn,
    BudgetPatchIn,
    BudgetsListOut,
    BudgetTypeLiteral,
)

router = Router(tags=['Budgets'])


@router.get('', response=BudgetsListOut)
def list_budgets(
    request: HttpRequest,
    year: int | None = None,
    month: int | None = None,
    budget_type: BudgetTypeLiteral | None = None,
    include_archived: bool = False,
    include_pending: bool = True,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.evaluate_budgets(
        profile_id=resolved_profile_id,
        year=year,
        month=month,
        budget_type=budget_type,
        include_archived=include_archived,
        include_pending=include_pending,
    )


@router.post('', response={201: BudgetEvaluatedOut})
def create_budget(
    request: HttpRequest,
    payload: BudgetIn,
    year: int | None = None,
    month: int | None = None,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    budget = services.create_budget(
        profile_id=resolved_profile_id,
        payload=payload,
        year=year,
        month=month,
    )
    return Status(201, budget)


@router.patch('/{budget_id}', response=BudgetEvaluatedOut)
def update_budget(
    request: HttpRequest,
    budget_id: int,
    payload: BudgetPatchIn,
    year: int | None = None,
    month: int | None = None,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.update_budget(
        profile_id=resolved_profile_id,
        budget_id=budget_id,
        payload=payload,
        year=year,
        month=month,
    )


@router.post('/{budget_id}/archive', response=BudgetEvaluatedOut)
def archive_budget(
    request: HttpRequest,
    budget_id: int,
    payload: BudgetArchiveIn | None = None,
    year: int | None = None,
    month: int | None = None,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.archive_budget(
        profile_id=resolved_profile_id,
        budget_id=budget_id,
        payload=payload,
        year=year,
        month=month,
    )


@router.post('/{budget_id}/restore', response=BudgetEvaluatedOut)
def restore_budget(
    request: HttpRequest,
    budget_id: int,
    year: int | None = None,
    month: int | None = None,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.restore_budget(
        profile_id=resolved_profile_id,
        budget_id=budget_id,
        year=year,
        month=month,
    )
