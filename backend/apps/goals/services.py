import math
from datetime import date

from core.exceptions import DomainError
from django.db import transaction
from django.db.models import BigIntegerField, Count, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.accounts.models import Account
from apps.categories.models import Category
from apps.goals.models import Goal, GoalContribution, GoalStatus
from apps.goals.schemas import (
    GoalContributionIn,
    GoalContributionOut,
    GoalContributionResultOut,
    GoalCreateIn,
    GoalDetailOut,
    GoalOut,
    GoalPatchIn,
    GoalsListOut,
    GoalSortBy,
    GoalsSummaryOut,
    GoalStatusFilter,
    GoalStatusIn,
)
from apps.transactions.models import (
    RecurrenceType,
    Transaction,
    TransactionType,
)

VALID_STATUSES = frozenset(
    {GoalStatus.ACTIVE, GoalStatus.COMPLETED, GoalStatus.ARCHIVED}
)


def compute_goal_metrics(
    *,
    target_cents: int,
    initial_cents: int,
    contributions_total_cents: int,
    target_date: date | None,
    today: date | None = None,
) -> tuple[int, int, float, int | None, int | None]:
    resolved_today = timezone.localdate() if today is None else today
    current_cents = initial_cents + contributions_total_cents
    remaining_cents = max(0, target_cents - current_cents)

    if target_cents > 0:
        progress_percent = round(
            min(100.0, max(0.0, (current_cents / target_cents) * 100)),
            2,
        )
    else:
        progress_percent = 0.0

    if target_date is None:
        days_remaining: int | None = None
        ideal_monthly_cents: int | None = None
    else:
        days_remaining = (target_date - resolved_today).days
        if remaining_cents <= 0:
            ideal_monthly_cents = 0
        elif days_remaining <= 0:
            ideal_monthly_cents = remaining_cents
        else:
            months_left = max(1, math.ceil(days_remaining / 30))
            ideal_monthly_cents = math.ceil(remaining_cents / months_left)

    return (
        current_cents,
        remaining_cents,
        progress_percent,
        days_remaining,
        ideal_monthly_cents,
    )


def compute_overall_progress_percent(
    total_current_cents: int,
    total_target_cents: int,
) -> float:
    if total_target_cents <= 0:
        return 0.0
    return round(
        min(100.0, max(0.0, (total_current_cents / total_target_cents) * 100)),
        2,
    )


def _annotated_goals_queryset(profile_id: int):
    return (
        Goal.objects.filter(profile_id=profile_id)
        .select_related('linked_account')
        .annotate(
            contributions_total_cents=Coalesce(
                Sum('contributions__amount_cents'),
                Value(0),
                output_field=BigIntegerField(),
            ),
            contributions_count=Count('contributions'),
        )
    )


def _serialize_goal(
    goal: Goal,
    *,
    today: date | None = None,
) -> GoalOut:
    contributions_total = int(
        getattr(goal, 'contributions_total_cents', 0) or 0
    )
    contributions_count = int(getattr(goal, 'contributions_count', 0) or 0)
    (
        current_cents,
        remaining_cents,
        progress_percent,
        days_remaining,
        ideal_monthly_cents,
    ) = compute_goal_metrics(
        target_cents=goal.target_cents,
        initial_cents=goal.initial_cents,
        contributions_total_cents=contributions_total,
        target_date=goal.target_date,
        today=today,
    )
    linked_account = goal.linked_account
    return GoalOut(
        id=goal.id,
        name=goal.name,
        icon=goal.icon,
        color=goal.color,
        target_cents=goal.target_cents,
        initial_cents=goal.initial_cents,
        target_date=goal.target_date,
        status=goal.status,
        completed_at=goal.completed_at,
        notes=goal.notes,
        linked_account_id=goal.linked_account_id,
        linked_account_name=(
            linked_account.name if linked_account is not None else None
        ),
        created_at=goal.created_at,
        updated_at=goal.updated_at,
        contributions_total_cents=contributions_total,
        current_cents=current_cents,
        remaining_cents=remaining_cents,
        progress_percent=progress_percent,
        days_remaining=days_remaining,
        ideal_monthly_cents=ideal_monthly_cents,
        contributions_count=contributions_count,
    )


def _serialize_contribution(contrib: GoalContribution) -> GoalContributionOut:
    tx = contrib.transaction
    return GoalContributionOut(
        id=contrib.id,
        goal_id=contrib.goal_id,
        kind='deposit' if contrib.amount_cents > 0 else 'withdrawal',
        amount_cents=contrib.amount_cents,
        contribution_date=contrib.contribution_date,
        notes=contrib.notes,
        transaction_id=contrib.transaction_id,
        transaction_description=tx.description if tx is not None else None,
        created_at=contrib.created_at,
        updated_at=contrib.updated_at,
    )


def _get_annotated_goal_or_404(profile_id: int, goal_id: int) -> Goal:
    goal = _annotated_goals_queryset(profile_id).filter(pk=goal_id).first()
    if goal is None:
        raise DomainError(
            detail='Objetivo não encontrado.',
            code='GOAL_NOT_FOUND',
            status_code=404,
        )
    return goal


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


def _validate_name(raw_name: str | None) -> str:
    cleaned = raw_name.strip() if raw_name is not None else ''
    if not cleaned:
        raise DomainError(
            detail='O nome do objetivo é obrigatório.',
            code='INVALID_GOAL_NAME',
            status_code=400,
        )
    if len(cleaned) > 120:
        raise DomainError(
            detail='O nome do objetivo deve ter no máximo 120 caracteres.',
            code='INVALID_GOAL_NAME',
            status_code=400,
        )
    return cleaned


def _validate_target_cents(target_cents: int | None) -> int:
    if target_cents is None or target_cents <= 0:
        raise DomainError(
            detail='O valor alvo do objetivo deve ser maior que zero.',
            code='INVALID_TARGET_AMOUNT',
            status_code=400,
        )
    return target_cents


def _validate_initial_cents(initial_cents: int | None) -> int:
    if initial_cents is None or initial_cents < 0:
        raise DomainError(
            detail='O valor inicial do objetivo não pode ser negativo.',
            code='INVALID_INITIAL_AMOUNT',
            status_code=400,
        )
    return initial_cents


def _validate_icon(raw_icon: str | None, *, default: str = 'target') -> str:
    cleaned = raw_icon.strip() if raw_icon is not None else ''
    if not cleaned:
        return default
    if len(cleaned) > 40:
        raise DomainError(
            detail='O ícone do objetivo deve ter no máximo 40 caracteres.',
            code='INVALID_GOAL_ICON',
            status_code=400,
        )
    return cleaned


def _validate_color(
    raw_color: str | None,
    *,
    default: str = '#DF9A26',
) -> str:
    cleaned = raw_color.strip() if raw_color is not None else ''
    if not cleaned:
        return default
    if len(cleaned) > 20:
        raise DomainError(
            detail='A cor do objetivo deve ter no máximo 20 caracteres.',
            code='INVALID_GOAL_COLOR',
            status_code=400,
        )
    return cleaned


def _sort_goal_items(
    items: list[GoalOut],
    sort_by: GoalSortBy,
) -> list[GoalOut]:
    if sort_by == 'progress':
        return sorted(
            items,
            key=lambda g: (
                -g.progress_percent,
                g.remaining_cents,
                g.name.lower(),
                g.id,
            ),
        )
    if sort_by == 'target_cents':
        return sorted(
            items,
            key=lambda g: (-g.target_cents, g.name.lower(), g.id),
        )
    if sort_by == 'name':
        return sorted(items, key=lambda g: (g.name.lower(), g.id))
    if sort_by == 'recent':
        return sorted(
            items,
            key=lambda g: (-g.created_at.timestamp(), -g.id),
        )
    # Default: 'target_date' (earliest deadline first, nulls last)
    return sorted(
        items,
        key=lambda g: (
            g.target_date is None,
            g.target_date or date.max,
            -g.created_at.timestamp(),
            -g.id,
        ),
    )


def list_goals(
    profile_id: int,
    status: GoalStatusFilter = 'active',
    sort_by: GoalSortBy = 'target_date',
    search: str | None = None,
) -> GoalsListOut:
    today = timezone.localdate()
    all_goals = list(_annotated_goals_queryset(profile_id))
    serialized_all = [_serialize_goal(goal, today=today) for goal in all_goals]

    active_count = 0
    completed_count = 0
    archived_count = 0
    total_target_cents = 0
    total_current_cents = 0
    total_remaining_cents = 0

    for item in serialized_all:
        if item.status == GoalStatus.ACTIVE:
            active_count += 1
            total_target_cents += item.target_cents
            total_current_cents += item.current_cents
            total_remaining_cents += item.remaining_cents
        elif item.status == GoalStatus.COMPLETED:
            completed_count += 1
        elif item.status == GoalStatus.ARCHIVED:
            archived_count += 1

    summary = GoalsSummaryOut(
        active_count=active_count,
        completed_count=completed_count,
        archived_count=archived_count,
        total_target_cents=total_target_cents,
        total_current_cents=total_current_cents,
        total_remaining_cents=total_remaining_cents,
        overall_progress_percent=compute_overall_progress_percent(
            total_current_cents=total_current_cents,
            total_target_cents=total_target_cents,
        ),
    )

    filtered = serialized_all
    if status != 'all':
        filtered = [item for item in filtered if item.status == status]

    cleaned_search = (search or '').strip().lower()
    if cleaned_search:
        filtered = [
            item
            for item in filtered
            if cleaned_search in item.name.lower()
            or cleaned_search in item.notes.lower()
        ]

    sorted_items = _sort_goal_items(filtered, sort_by)
    return GoalsListOut(items=sorted_items, summary=summary)


@transaction.atomic
def create_goal(profile_id: int, payload: GoalCreateIn) -> GoalOut:
    name = _validate_name(payload.name)
    target_cents = _validate_target_cents(payload.target_cents)
    initial_cents = _validate_initial_cents(payload.initial_cents)
    icon = _validate_icon(payload.icon)
    color = _validate_color(payload.color)
    notes = (payload.notes or '').strip()

    linked_account: Account | None = None
    if payload.linked_account_id is not None:
        linked_account = _get_account_or_404(
            profile_id=profile_id,
            account_id=payload.linked_account_id,
        )

    if initial_cents >= target_cents:
        initial_status = GoalStatus.COMPLETED
        completed_at = timezone.now()
    else:
        initial_status = GoalStatus.ACTIVE
        completed_at = None

    goal = Goal.objects.create(
        profile_id=profile_id,
        linked_account=linked_account,
        name=name,
        icon=icon,
        color=color,
        target_cents=target_cents,
        initial_cents=initial_cents,
        target_date=payload.target_date,
        status=initial_status,
        completed_at=completed_at,
        notes=notes,
    )
    return _serialize_goal(_get_annotated_goal_or_404(profile_id, goal.id))


def get_goal_detail(profile_id: int, goal_id: int) -> GoalDetailOut:
    goal = _get_annotated_goal_or_404(profile_id, goal_id)
    goal_out = _serialize_goal(goal)
    contributions_qs = (
        GoalContribution.objects.filter(goal_id=goal.id)
        .select_related('transaction')
        .order_by('-contribution_date', '-created_at', '-id')
    )
    contributions = [
        _serialize_contribution(contrib) for contrib in contributions_qs
    ]
    return GoalDetailOut(
        **goal_out.model_dump(),
        contributions=contributions,
    )


@transaction.atomic
def update_goal(
    profile_id: int,
    goal_id: int,
    payload: GoalPatchIn,
) -> GoalOut:
    goal = _get_annotated_goal_or_404(profile_id, goal_id)
    contributions_total = int(
        getattr(goal, 'contributions_total_cents', 0) or 0
    )
    data = payload.model_dump(exclude_unset=True)

    if 'name' in data:
        goal.name = _validate_name(data['name'])

    if 'icon' in data and data['icon'] is not None:
        raw_icon = data['icon'].strip()
        if not raw_icon:
            raise DomainError(
                detail='O ícone do objetivo não pode ser vazio.',
                code='INVALID_GOAL_ICON',
                status_code=400,
            )
        goal.icon = _validate_icon(raw_icon)

    if 'color' in data and data['color'] is not None:
        raw_color = data['color'].strip()
        if not raw_color:
            raise DomainError(
                detail='A cor do objetivo não pode ser vazia.',
                code='INVALID_GOAL_COLOR',
                status_code=400,
            )
        goal.color = _validate_color(raw_color)

    if 'target_cents' in data:
        goal.target_cents = _validate_target_cents(data['target_cents'])

    if 'initial_cents' in data:
        new_initial = _validate_initial_cents(data['initial_cents'])
        if new_initial + contributions_total < 0:
            raise DomainError(
                detail=(
                    'O valor inicial informado deixaria o saldo do objetivo '
                    'negativo.'
                ),
                code='INSUFFICIENT_GOAL_BALANCE',
                status_code=400,
            )
        goal.initial_cents = new_initial

    if payload.clear_target_date:
        goal.target_date = None
    elif 'target_date' in data:
        goal.target_date = data['target_date']

    if payload.clear_linked_account:
        goal.linked_account = None
    elif 'linked_account_id' in data:
        if data['linked_account_id'] is None:
            goal.linked_account = None
        else:
            goal.linked_account = _get_account_or_404(
                profile_id=profile_id,
                account_id=data['linked_account_id'],
            )

    if 'notes' in data:
        goal.notes = '' if data['notes'] is None else data['notes'].strip()

    new_current_cents = goal.initial_cents + contributions_total
    if goal.status == GoalStatus.ACTIVE and (
        new_current_cents >= goal.target_cents
    ):
        goal.status = GoalStatus.COMPLETED
        goal.completed_at = timezone.now()
    elif goal.status == GoalStatus.COMPLETED and (
        new_current_cents < goal.target_cents
    ):
        goal.status = GoalStatus.ACTIVE
        goal.completed_at = None

    goal.save()
    return _serialize_goal(_get_annotated_goal_or_404(profile_id, goal.id))


@transaction.atomic
def delete_goal(profile_id: int, goal_id: int) -> None:
    goal = Goal.objects.filter(pk=goal_id, profile_id=profile_id).first()
    if goal is None:
        raise DomainError(
            detail='Objetivo não encontrado.',
            code='GOAL_NOT_FOUND',
            status_code=404,
        )
    # Delete contributions first to satisfy PROTECT on GoalContribution.goal.
    # Linked bank transactions are preserved untouched.
    goal.contributions.all().delete()
    goal.delete()


@transaction.atomic
def update_goal_status(
    profile_id: int,
    goal_id: int,
    payload: GoalStatusIn,
) -> GoalOut:
    if payload.status not in VALID_STATUSES:
        raise DomainError(
            detail='Status de objetivo inválido.',
            code='INVALID_GOAL_STATUS',
            status_code=400,
        )
    goal = Goal.objects.filter(pk=goal_id, profile_id=profile_id).first()
    if goal is None:
        raise DomainError(
            detail='Objetivo não encontrado.',
            code='GOAL_NOT_FOUND',
            status_code=404,
        )

    goal.status = payload.status
    if payload.status == GoalStatus.COMPLETED:
        if goal.completed_at is None:
            goal.completed_at = timezone.now()
    elif payload.status == GoalStatus.ACTIVE:
        goal.completed_at = None

    goal.save(update_fields=['status', 'completed_at', 'updated_at'])
    return _serialize_goal(_get_annotated_goal_or_404(profile_id, goal.id))


def _create_contribution_transaction(
    *,
    profile_id: int,
    goal: Goal,
    payload: GoalContributionIn,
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

    prefix = (
        'Aporte objetivo' if payload.kind == 'deposit' else 'Resgate objetivo'
    )
    description = f'{prefix}: {goal.name}'[:200]
    tx_notes = cleaned_notes or None

    if payload.destination_account_id is not None:
        if payload.destination_account_id == payload.account_id:
            raise DomainError(
                detail=(
                    'A conta de origem e a conta de destino devem ser '
                    'distintas.'
                ),
                code='SAME_TRANSFER_ACCOUNT',
                status_code=400,
            )
        destination_account = _get_account_or_404(
            profile_id=profile_id,
            account_id=payload.destination_account_id,
        )
        return Transaction.objects.create(
            profile_id=profile_id,
            type=TransactionType.TRANSFER,
            description=description,
            amount_cents=payload.amount_cents,
            date_transaction=payload.contribution_date,
            date_due=payload.contribution_date,
            date_effective=payload.contribution_date,
            is_effective=True,
            account=account,
            destination_account=destination_account,
            category=None,
            recurrence_type=RecurrenceType.VARIABLE,
            notes=tx_notes,
        )

    tx_type = (
        TransactionType.EXPENSE
        if payload.kind == 'deposit'
        else TransactionType.INCOME
    )
    category: Category | None = None
    if payload.category_id is not None:
        category = _get_category_or_404(
            profile_id=profile_id,
            category_id=payload.category_id,
            expected_type=tx_type,
        )

    return Transaction.objects.create(
        profile_id=profile_id,
        type=tx_type,
        description=description,
        amount_cents=payload.amount_cents,
        date_transaction=payload.contribution_date,
        date_due=payload.contribution_date,
        date_effective=payload.contribution_date,
        is_effective=True,
        account=account,
        destination_account=None,
        category=category,
        recurrence_type=RecurrenceType.VARIABLE,
        notes=tx_notes,
    )


@transaction.atomic
def create_contribution(
    profile_id: int,
    goal_id: int,
    payload: GoalContributionIn,
) -> GoalContributionResultOut:
    if payload.amount_cents <= 0:
        raise DomainError(
            detail='O valor da movimentação deve ser maior que zero.',
            code='INVALID_AMOUNT',
            status_code=400,
        )

    goal = _get_annotated_goal_or_404(profile_id, goal_id)
    existing_sum = int(getattr(goal, 'contributions_total_cents', 0) or 0)
    current_cents = goal.initial_cents + existing_sum

    signed_amount = (
        payload.amount_cents
        if payload.kind == 'deposit'
        else -payload.amount_cents
    )
    new_current_cents = current_cents + signed_amount
    if payload.kind == 'withdrawal' and new_current_cents < 0:
        raise DomainError(
            detail=(
                'Saldo insuficiente no objetivo para realizar este resgate.'
            ),
            code='INSUFFICIENT_GOAL_BALANCE',
            status_code=400,
        )

    cleaned_notes = (payload.notes or '').strip()
    created_tx: Transaction | None = None
    if payload.create_transaction:
        created_tx = _create_contribution_transaction(
            profile_id=profile_id,
            goal=goal,
            payload=payload,
            cleaned_notes=cleaned_notes,
        )

    contrib = GoalContribution.objects.create(
        goal=goal,
        amount_cents=signed_amount,
        contribution_date=payload.contribution_date,
        transaction=created_tx,
        notes=cleaned_notes,
    )

    if (
        payload.kind == 'deposit'
        and goal.status == GoalStatus.ACTIVE
        and new_current_cents >= goal.target_cents
    ):
        goal.status = GoalStatus.COMPLETED
        goal.completed_at = timezone.now()
        goal.save(update_fields=['status', 'completed_at', 'updated_at'])

    refreshed_goal = _get_annotated_goal_or_404(profile_id, goal.id)
    contrib.transaction = created_tx
    return GoalContributionResultOut(
        goal=_serialize_goal(refreshed_goal),
        contribution=_serialize_contribution(contrib),
    )


@transaction.atomic
def delete_contribution(
    profile_id: int,
    goal_id: int,
    contribution_id: int,
) -> GoalOut:
    goal = _get_annotated_goal_or_404(profile_id, goal_id)
    contrib = GoalContribution.objects.filter(
        pk=contribution_id,
        goal_id=goal.id,
    ).first()
    if contrib is None:
        raise DomainError(
            detail='Aporte não encontrado para este objetivo.',
            code='CONTRIBUTION_NOT_FOUND',
            status_code=404,
        )

    existing_sum = int(getattr(goal, 'contributions_total_cents', 0) or 0)
    new_current_cents = (
        goal.initial_cents + existing_sum - contrib.amount_cents
    )
    if new_current_cents < 0:
        raise DomainError(
            detail=(
                'Não é possível excluir este aporte pois o saldo do objetivo '
                'ficaria negativo.'
            ),
            code='INSUFFICIENT_GOAL_BALANCE',
            status_code=400,
        )

    contrib.delete()

    if (
        goal.status == GoalStatus.COMPLETED
        and new_current_cents < goal.target_cents
    ):
        goal.status = GoalStatus.ACTIVE
        goal.completed_at = None
        goal.save(update_fields=['status', 'completed_at', 'updated_at'])
    elif (
        goal.status == GoalStatus.ACTIVE
        and new_current_cents >= goal.target_cents
    ):
        goal.status = GoalStatus.COMPLETED
        goal.completed_at = timezone.now()
        goal.save(update_fields=['status', 'completed_at', 'updated_at'])

    return _serialize_goal(_get_annotated_goal_or_404(profile_id, goal.id))
