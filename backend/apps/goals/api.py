from core.context import resolve_profile_id
from django.http import HttpRequest
from ninja import Router, Status

from apps.goals import services
from apps.goals.schemas import (
    GoalContributionIn,
    GoalContributionResultOut,
    GoalCreateIn,
    GoalDetailOut,
    GoalOut,
    GoalPatchIn,
    GoalsListOut,
    GoalSortBy,
    GoalStatusFilter,
    GoalStatusIn,
)

router = Router(tags=['Goals'])


@router.get('', response=GoalsListOut)
def list_goals(
    request: HttpRequest,
    status: GoalStatusFilter = 'active',
    sort_by: GoalSortBy = 'target_date',
    search: str | None = None,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.list_goals(
        profile_id=resolved_profile_id,
        status=status,
        sort_by=sort_by,
        search=search,
    )


@router.post('', response={201: GoalOut})
def create_goal(
    request: HttpRequest,
    payload: GoalCreateIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    goal = services.create_goal(
        profile_id=resolved_profile_id,
        payload=payload,
    )
    return Status(201, goal)


@router.get('/{goal_id}', response=GoalDetailOut)
def get_goal_detail(
    request: HttpRequest,
    goal_id: int,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.get_goal_detail(
        profile_id=resolved_profile_id,
        goal_id=goal_id,
    )


@router.patch('/{goal_id}', response=GoalOut)
def update_goal(
    request: HttpRequest,
    goal_id: int,
    payload: GoalPatchIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.update_goal(
        profile_id=resolved_profile_id,
        goal_id=goal_id,
        payload=payload,
    )


@router.delete('/{goal_id}', response={204: None})
def delete_goal(
    request: HttpRequest,
    goal_id: int,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    services.delete_goal(
        profile_id=resolved_profile_id,
        goal_id=goal_id,
    )
    return Status(204, None)


@router.post('/{goal_id}/status', response=GoalOut)
def update_goal_status(
    request: HttpRequest,
    goal_id: int,
    payload: GoalStatusIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.update_goal_status(
        profile_id=resolved_profile_id,
        goal_id=goal_id,
        payload=payload,
    )


@router.post(
    '/{goal_id}/contributions',
    response={201: GoalContributionResultOut},
)
def create_contribution(
    request: HttpRequest,
    goal_id: int,
    payload: GoalContributionIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    result = services.create_contribution(
        profile_id=resolved_profile_id,
        goal_id=goal_id,
        payload=payload,
    )
    return Status(201, result)


@router.delete(
    '/{goal_id}/contributions/{contribution_id}',
    response=GoalOut,
)
def delete_contribution(
    request: HttpRequest,
    goal_id: int,
    contribution_id: int,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.delete_contribution(
        profile_id=resolved_profile_id,
        goal_id=goal_id,
        contribution_id=contribution_id,
    )
