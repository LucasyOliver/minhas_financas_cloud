import calendar
import re
from datetime import date

from core.exceptions import DomainError
from django.db import connection, transaction
from django.db.models import DateField, F, Q, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.budgets.models import (
    Budget,
    BudgetCard,
    BudgetDateReference,
    BudgetLimitHistory,
    BudgetPeriodType,
    BudgetScope,
    BudgetTag,
    BudgetType,
)
from apps.budgets.schemas import (
    BudgetAlertStatusLiteral,
    BudgetArchiveIn,
    BudgetEvaluatedOut,
    BudgetIn,
    BudgetPatchIn,
    BudgetsListOut,
)
from apps.cards.models import CreditCard
from apps.categories.models import Category, Tag
from apps.transactions.models import Transaction, TransactionType
from apps.transactions.services import ensure_materialized

MONTH_STR_RE = re.compile(r'^(\d{4})-(0[1-9]|1[0-2])$')
CUSTOM_LIMIT_MONTH = '0000-00'
DEFAULT_EXPENSE_COLOR = '#2563EB'
DEFAULT_INCOME_COLOR = '#10B981'
DEFAULT_BUDGET_ICON = 'piggy-bank'
VALID_BUDGET_TYPES = frozenset({BudgetType.EXPENSE, BudgetType.INCOME})
VALID_DATE_REFERENCES = frozenset(
    {
        BudgetDateReference.TRANSACTION,
        BudgetDateReference.DUE,
        BudgetDateReference.EFFECTIVE,
    }
)


def _format_month(year: int, month: int) -> str:
    return f'{year:04d}-{month:02d}'


def _parse_month_str(value: str) -> tuple[int, int]:
    year_str, month_str = value.split('-', maxsplit=1)
    return int(year_str), int(month_str)


def _current_month_str() -> str:
    today = timezone.localdate()
    return _format_month(today.year, today.month)


def _resolve_period(
    year: int | None,
    month: int | None,
) -> tuple[int, int]:
    today = timezone.localdate()
    resolved_year = today.year if year is None else year
    resolved_month = today.month if month is None else month

    if not (2000 <= resolved_year <= 2100) or not (1 <= resolved_month <= 12):
        raise DomainError(
            detail='Período informado inválido.',
            code='INVALID_PERIOD',
            status_code=400,
        )
    return resolved_year, resolved_month


def _month_bounds(year: int, month: int) -> tuple[date, date]:
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, 1), date(year, month, last_day)


def _validate_month_str(raw_value: str, field_label: str) -> str:
    cleaned = raw_value.strip()
    match = MONTH_STR_RE.match(cleaned)
    if match is None:
        raise DomainError(
            detail=f'{field_label} deve estar no formato YYYY-MM (01..12).',
            code='INVALID_MONTH_FORMAT',
            status_code=400,
        )
    year = int(match.group(1))
    if not (2000 <= year <= 2100):
        raise DomainError(
            detail=f'{field_label} fora do intervalo de anos suportado.',
            code='INVALID_MONTH_FORMAT',
            status_code=400,
        )
    return cleaned


def _validate_name(raw_name: str | None) -> str:
    cleaned = raw_name.strip() if raw_name is not None else ''
    if not cleaned:
        raise DomainError(
            detail='O nome do orçamento é obrigatório.',
            code='INVALID_BUDGET_NAME',
            status_code=400,
        )
    if len(cleaned) > 100:
        raise DomainError(
            detail='O nome do orçamento deve ter no máximo 100 caracteres.',
            code='INVALID_BUDGET_NAME',
            status_code=400,
        )
    return cleaned


def _validate_limit_cents(limit_cents: int | None) -> int:
    if limit_cents is None or limit_cents < 0:
        raise DomainError(
            detail='O valor limite do orçamento deve ser maior ou igual a '
            'zero.',
            code='INVALID_LIMIT',
            status_code=400,
        )
    return limit_cents


def _validate_alert_threshold(value: int | None) -> int:
    if value is None or not (1 <= value <= 100):
        raise DomainError(
            detail='O percentual de alerta deve estar entre 1 e 100.',
            code='INVALID_ALERT_THRESHOLD',
            status_code=400,
        )
    return value


def _validate_date_reference(date_reference: str) -> str:
    if date_reference not in VALID_DATE_REFERENCES:
        raise DomainError(
            detail='Data de referência inválida.',
            code='INVALID_DATE_REFERENCE',
            status_code=400,
        )
    return date_reference


def _validate_color(raw_color: str | None) -> str:
    cleaned = raw_color.strip() if raw_color is not None else ''
    if len(cleaned) > 20:
        raise DomainError(
            detail='A cor do orçamento deve ter no máximo 20 caracteres.',
            code='INVALID_BUDGET_COLOR',
            status_code=400,
        )
    return cleaned


def _validate_icon(raw_icon: str | None) -> str:
    cleaned = raw_icon.strip() if raw_icon is not None else ''
    if len(cleaned) > 40:
        raise DomainError(
            detail='O ícone do orçamento deve ter no máximo 40 caracteres.',
            code='INVALID_BUDGET_ICON',
            status_code=400,
        )
    return cleaned


def _validate_percentage_of_income(
    is_percentage_of_income: bool,
    percentage_of_income_bps: int | None,
) -> int | None:
    if is_percentage_of_income:
        if percentage_of_income_bps is None or not (
            1 <= percentage_of_income_bps <= 10000
        ):
            raise DomainError(
                detail=(
                    'O percentual das receitas deve estar entre 0,01% e '
                    '100,00% (1 a 10000 bps).'
                ),
                code='INVALID_PERCENTAGE_OF_INCOME',
                status_code=400,
            )
        return percentage_of_income_bps

    if percentage_of_income_bps is not None and not (
        1 <= percentage_of_income_bps <= 10000
    ):
        raise DomainError(
            detail=(
                'O percentual das receitas deve estar entre 0,01% e '
                '100,00% (1 a 10000 bps).'
            ),
            code='INVALID_PERCENTAGE_OF_INCOME',
            status_code=400,
        )
    return percentage_of_income_bps


def _validate_scope_and_category(
    profile_id: int,
    budget_type: str,
    scope: str,
    category_id: int | None,
) -> Category | None:
    if scope == BudgetScope.GENERAL:
        if category_id is not None:
            raise DomainError(
                detail='Orçamento geral não pode vincular uma categoria.',
                code='CATEGORY_NOT_ALLOWED_FOR_GENERAL',
                status_code=400,
            )
        return None

    if scope not in (BudgetScope.CATEGORY, BudgetScope.SUBCATEGORY):
        raise DomainError(
            detail='Escopo de orçamento inválido.',
            code='INVALID_BUDGET_SCOPE',
            status_code=400,
        )

    if category_id is None:
        raise DomainError(
            detail='Selecione uma categoria para este escopo de orçamento.',
            code='CATEGORY_REQUIRED',
            status_code=400,
        )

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

    if category.type != budget_type:
        raise DomainError(
            detail='A categoria selecionada não corresponde ao tipo do '
            'orçamento.',
            code='CATEGORY_TYPE_MISMATCH',
            status_code=400,
        )

    if scope == BudgetScope.CATEGORY and category.parent_id is not None:
        raise DomainError(
            detail='O escopo de categoria exige uma categoria principal '
            '(raiz).',
            code='CATEGORY_MUST_BE_ROOT',
            status_code=400,
        )

    if scope == BudgetScope.SUBCATEGORY and category.parent_id is None:
        raise DomainError(
            detail='O escopo de subcategoria exige uma subcategoria.',
            code='CATEGORY_MUST_BE_SUBCATEGORY',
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


def _validate_credit_cards(
    profile_id: int,
    budget_type: str,
    credit_card_ids: list[int],
) -> list[int]:
    unique_ids = list(dict.fromkeys(credit_card_ids))
    if not unique_ids:
        return []
    if budget_type != BudgetType.EXPENSE:
        raise DomainError(
            detail='Filtro por cartões de crédito só é permitido em '
            'orçamentos de despesa.',
            code='CARDS_ONLY_FOR_EXPENSE',
            status_code=400,
        )
    found_count = CreditCard.objects.filter(
        profile_id=profile_id,
        id__in=unique_ids,
    ).count()
    if found_count != len(unique_ids):
        raise DomainError(
            detail='Um ou mais cartões de crédito não foram encontrados '
            'neste perfil.',
            code='CARD_NOT_FOUND',
            status_code=404,
        )
    return unique_ids


def _replace_budget_tags(budget_id: int, tag_ids: list[int]) -> None:
    BudgetTag.objects.filter(budget_id=budget_id).delete()
    if tag_ids:
        BudgetTag.objects.bulk_create(
            [
                BudgetTag(budget_id=budget_id, tag_id=tag_id)
                for tag_id in tag_ids
            ],
            ignore_conflicts=True,
        )


def _replace_budget_cards(budget_id: int, credit_card_ids: list[int]) -> None:
    BudgetCard.objects.filter(budget_id=budget_id).delete()
    if credit_card_ids:
        BudgetCard.objects.bulk_create(
            [
                BudgetCard(budget_id=budget_id, credit_card_id=card_id)
                for card_id in credit_card_ids
            ],
            ignore_conflicts=True,
        )


def _base_budget_queryset(profile_id: int):
    return (
        Budget.objects.filter(profile_id=profile_id)
        .select_related('category')
        .prefetch_related('limit_history', 'budget_tags', 'budget_cards')
    )


def _get_budget_or_404(profile_id: int, budget_id: int) -> Budget:
    budget = _base_budget_queryset(profile_id).filter(pk=budget_id).first()
    if budget is None:
        raise DomainError(
            detail='Orçamento não encontrado.',
            code='BUDGET_NOT_FOUND',
            status_code=404,
        )
    return budget


def _resolve_effective_limit(budget: Budget, target_month: str) -> int:
    history_entries = list(budget.limit_history.all())
    if not history_entries:
        return 0

    history_entries.sort(
        key=lambda item: (item.effective_from_month, item.id),
        reverse=True,
    )

    if budget.period_type == BudgetPeriodType.CUSTOM:
        for entry in history_entries:
            if entry.effective_from_month <= target_month:
                return entry.limit_cents
        return history_entries[0].limit_cents

    for entry in history_entries:
        if entry.effective_from_month <= target_month:
            return entry.limit_cents
    return 0


def _aggregate_budget_spending(
    profile_id: int,
    budget_ids: list[int],
    month_start: date,
    month_end: date,
) -> dict[int, tuple[int, int]]:
    if not budget_ids:
        return {}

    placeholders = ', '.join(['%s'] * len(budget_ids))
    sql = f"""
        SELECT
            b.id,
            COALESCE(
                SUM(
                    CASE
                        WHEN t.is_effective = TRUE THEN t.amount_cents
                        ELSE 0
                    END
                ),
                0
            ) AS spent_effective_cents,
            COALESCE(SUM(t.amount_cents), 0) AS spent_total_cents
        FROM budgets b
        LEFT JOIN transactions t
            ON t.profile_id = b.profile_id
           AND t.type = b.budget_type
           AND (
               b.include_ignored_transactions = TRUE
               OR t.ignore_in_totals = FALSE
           )
           AND (
               CASE b.date_reference
                   WHEN 'transaction' THEN t.date_transaction
                   WHEN 'effective' THEN COALESCE(t.date_effective, t.date_due)
                   ELSE t.date_due
               END
           ) BETWEEN CASE
                       WHEN b.period_type = 'custom' THEN b.custom_start_date
                       ELSE %s
                     END
                 AND CASE
                       WHEN b.period_type = 'custom' THEN b.custom_end_date
                       ELSE %s
                     END
           AND (
               b.scope = 'general'
               OR (b.scope = 'subcategory' AND t.category_id = b.category_id)
               OR (
                   b.scope = 'category'
                   AND t.category_id IN (
                       SELECT c.id
                       FROM categories c
                       WHERE c.id = b.category_id
                          OR c.parent_id = b.category_id
                   )
               )
           )
           AND (
               NOT EXISTS (
                   SELECT 1 FROM budget_tags bt WHERE bt.budget_id = b.id
               )
               OR EXISTS (
                   SELECT 1
                   FROM budget_tags bt
                   INNER JOIN transaction_tags tt ON tt.tag_id = bt.tag_id
                   WHERE bt.budget_id = b.id
                     AND tt.transaction_id = t.id
               )
           )
           AND (
               NOT EXISTS (
                   SELECT 1 FROM budget_cards bc WHERE bc.budget_id = b.id
               )
               OR EXISTS (
                   SELECT 1
                   FROM budget_cards bc
                   WHERE bc.budget_id = b.id
                     AND bc.credit_card_id = t.credit_card_id
               )
           )
        WHERE b.profile_id = %s
          AND b.id IN ({placeholders})
        GROUP BY b.id
    """

    params: list[int | str] = [
        month_start.isoformat(),
        month_end.isoformat(),
        profile_id,
        *budget_ids,
    ]
    with connection.cursor() as cursor:
        cursor.execute(sql, params)
        rows = cursor.fetchall()

    return {int(row[0]): (int(row[1]), int(row[2])) for row in rows}


def _budget_period_bounds(
    budget: Budget,
    month_start: date,
    month_end: date,
) -> tuple[date, date]:
    if (
        budget.period_type == BudgetPeriodType.CUSTOM
        and budget.custom_start_date is not None
        and budget.custom_end_date is not None
    ):
        return budget.custom_start_date, budget.custom_end_date
    return month_start, month_end


def _compute_income_base_cents(
    profile_id: int,
    date_start: date,
    date_end: date,
    date_reference: str = BudgetDateReference.DUE,
    include_pending: bool = True,
) -> int:
    qs = Transaction.objects.filter(
        profile_id=profile_id,
        type=TransactionType.INCOME,
        ignore_in_totals=False,
    )
    if not include_pending:
        qs = qs.filter(is_effective=True)

    if date_reference == BudgetDateReference.TRANSACTION:
        qs = qs.annotate(ref_date=F('date_transaction'))
    elif date_reference == BudgetDateReference.EFFECTIVE:
        qs = qs.annotate(
            ref_date=Coalesce(
                'date_effective',
                'date_due',
                output_field=DateField(),
            )
        )
    else:
        qs = qs.annotate(ref_date=F('date_due'))

    agg = qs.filter(
        ref_date__gte=date_start,
        ref_date__lte=date_end,
    ).aggregate(total=Coalesce(Sum('amount_cents'), Value(0)))
    return int(agg['total'])


def _resolve_effective_color_and_icon(budget: Budget) -> tuple[str, str]:
    category = budget.category
    default_color = (
        DEFAULT_INCOME_COLOR
        if budget.budget_type == BudgetType.INCOME
        else DEFAULT_EXPENSE_COLOR
    )
    effective_color = (
        budget.color
        or (category.color if category is not None and category.color else '')
        or default_color
    )
    effective_icon = (
        budget.icon
        or (category.icon if category is not None and category.icon else '')
        or DEFAULT_BUDGET_ICON
    )
    return effective_color, effective_icon


def _compute_utilization_and_status(
    limit_cents: int,
    spent_total_cents: int,
    alert_threshold_percent: int,
    *,
    alert_enabled: bool = True,
    is_percentage_of_income: bool = False,
) -> tuple[float, BudgetAlertStatusLiteral, bool]:
    if limit_cents > 0:
        utilization_percent = round((spent_total_cents / limit_cents) * 100, 1)
    elif is_percentage_of_income:
        utilization_percent = 0.0
    elif spent_total_cents > 0:
        utilization_percent = 100.0
    else:
        utilization_percent = 0.0

    if limit_cents > 0 and spent_total_cents > limit_cents:
        alert_status: BudgetAlertStatusLiteral = 'exceeded'
    elif (
        not is_percentage_of_income
        and limit_cents == 0
        and spent_total_cents > 0
    ):
        alert_status = 'exceeded'
    elif (
        alert_enabled
        and limit_cents > 0
        and utilization_percent >= alert_threshold_percent
    ):
        alert_status = 'warning'
    else:
        alert_status = 'ok'

    alert_triggered = bool(
        alert_enabled
        and limit_cents > 0
        and utilization_percent >= alert_threshold_percent
    )

    return utilization_percent, alert_status, alert_triggered


def _build_evaluated_out(
    budget: Budget,
    target_month: str,
    spent_effective_cents: int,
    spent_total_cents: int,
    income_base_cents: int | None = None,
) -> BudgetEvaluatedOut:
    if budget.is_percentage_of_income:
        resolved_income_base = (
            0 if income_base_cents is None else income_base_cents
        )
        if budget.percentage_of_income_bps and resolved_income_base > 0:
            limit_cents = (
                resolved_income_base * budget.percentage_of_income_bps + 5000
            ) // 10000
        else:
            limit_cents = 0
    else:
        resolved_income_base = None
        limit_cents = _resolve_effective_limit(budget, target_month)

    current_balance_cents = limit_cents - spent_effective_cents
    projected_balance_cents = limit_cents - spent_total_cents
    (
        utilization_percent,
        alert_status,
        alert_triggered,
    ) = _compute_utilization_and_status(
        limit_cents=limit_cents,
        spent_total_cents=spent_total_cents,
        alert_threshold_percent=budget.alert_threshold_percent,
        alert_enabled=budget.alert_enabled,
        is_percentage_of_income=budget.is_percentage_of_income,
    )

    category = budget.category
    effective_color, effective_icon = _resolve_effective_color_and_icon(budget)
    tag_ids = sorted(bt.tag_id for bt in budget.budget_tags.all())
    credit_card_ids = sorted(
        bc.credit_card_id for bc in budget.budget_cards.all()
    )

    return BudgetEvaluatedOut(
        id=budget.id,
        name=budget.name,
        budget_type=budget.budget_type,
        scope=budget.scope,
        category_id=budget.category_id,
        category_icon=category.icon if category is not None else None,
        category_color=category.color if category is not None else None,
        color=budget.color,
        icon=budget.icon,
        effective_color=effective_color,
        effective_icon=effective_icon,
        period_type=budget.period_type,
        start_month=budget.start_month,
        custom_start_date=budget.custom_start_date,
        custom_end_date=budget.custom_end_date,
        date_reference=budget.date_reference,
        alert_threshold_percent=budget.alert_threshold_percent,
        alert_enabled=budget.alert_enabled,
        alert_triggered=alert_triggered,
        include_in_forecast=budget.include_in_forecast,
        show_on_dashboard=budget.show_on_dashboard,
        is_percentage_of_income=budget.is_percentage_of_income,
        percentage_of_income_bps=budget.percentage_of_income_bps,
        income_base_cents=resolved_income_base,
        include_ignored_transactions=budget.include_ignored_transactions,
        ignore_in_breakdown=budget.ignore_in_breakdown,
        is_archived=budget.is_archived,
        archived_from_month=budget.archived_from_month,
        tag_ids=tag_ids,
        credit_card_ids=credit_card_ids,
        limit_cents=limit_cents,
        spent_effective_cents=spent_effective_cents,
        spent_total_cents=spent_total_cents,
        current_balance_cents=current_balance_cents,
        projected_balance_cents=projected_balance_cents,
        utilization_percent=utilization_percent,
        alert_status=alert_status,
    )


def _evaluate_single_budget(
    profile_id: int,
    budget_id: int,
    year: int,
    month: int,
    include_pending: bool = True,
) -> BudgetEvaluatedOut:
    budget = _get_budget_or_404(profile_id, budget_id)
    month_start, month_end = _month_bounds(year, month)
    materialize_until = month_end
    if (
        budget.period_type == BudgetPeriodType.CUSTOM
        and budget.custom_end_date is not None
        and budget.custom_end_date > materialize_until
    ):
        materialize_until = budget.custom_end_date
    ensure_materialized(profile_id=profile_id, up_to_date=materialize_until)

    spending = _aggregate_budget_spending(
        profile_id=profile_id,
        budget_ids=[budget.id],
        month_start=month_start,
        month_end=month_end,
    )
    spent_effective_cents, spent_total_cents = spending.get(budget.id, (0, 0))
    income_base_cents: int | None = None
    if budget.is_percentage_of_income:
        date_start, date_end = _budget_period_bounds(
            budget,
            month_start,
            month_end,
        )
        income_base_cents = _compute_income_base_cents(
            profile_id=profile_id,
            date_start=date_start,
            date_end=date_end,
            date_reference=budget.date_reference,
            include_pending=include_pending,
        )
    return _build_evaluated_out(
        budget=budget,
        target_month=_format_month(year, month),
        spent_effective_cents=spent_effective_cents,
        spent_total_cents=spent_total_cents,
        income_base_cents=income_base_cents,
    )


def _today_marker_for_period(year: int, month: int) -> float | None:
    today = timezone.localdate()
    if today.year != year or today.month != month:
        return None
    last_day = calendar.monthrange(year, month)[1]
    return round((today.day / last_day) * 100, 1)


def evaluate_budgets(
    profile_id: int,
    year: int | None = None,
    month: int | None = None,
    budget_type: str | None = None,
    include_archived: bool = False,
    include_pending: bool = True,
) -> BudgetsListOut:
    resolved_year, resolved_month = _resolve_period(year, month)
    if budget_type is not None and budget_type not in VALID_BUDGET_TYPES:
        raise DomainError(
            detail='Tipo de orçamento inválido.',
            code='INVALID_BUDGET_TYPE',
            status_code=400,
        )

    month_start, month_end = _month_bounds(resolved_year, resolved_month)
    target_month = _format_month(resolved_year, resolved_month)

    qs = _base_budget_queryset(profile_id)
    if budget_type is not None:
        qs = qs.filter(budget_type=budget_type)

    if include_archived:
        monthly_q = Q(period_type=BudgetPeriodType.MONTHLY) & (
            Q(is_archived=True) | Q(start_month__lte=target_month)
        )
        custom_q = Q(period_type=BudgetPeriodType.CUSTOM) & (
            Q(is_archived=True)
            | Q(
                custom_start_date__lte=month_end,
                custom_end_date__gte=month_start,
            )
        )
        budgets = list(qs.filter(monthly_q | custom_q))
    else:
        monthly_active_q = (
            Q(period_type=BudgetPeriodType.MONTHLY)
            & Q(start_month__lte=target_month)
            & (
                Q(is_archived=False, archived_from_month__isnull=True)
                | Q(archived_from_month__gt=target_month)
            )
        )
        custom_active_q = Q(
            period_type=BudgetPeriodType.CUSTOM,
            is_archived=False,
            custom_start_date__lte=month_end,
            custom_end_date__gte=month_start,
        )
        budgets = list(qs.filter(monthly_active_q | custom_active_q))

    materialize_until = month_end
    for budget in budgets:
        if (
            budget.period_type == BudgetPeriodType.CUSTOM
            and budget.custom_end_date is not None
            and budget.custom_end_date > materialize_until
        ):
            materialize_until = budget.custom_end_date
    ensure_materialized(profile_id=profile_id, up_to_date=materialize_until)

    spending_by_budget = _aggregate_budget_spending(
        profile_id=profile_id,
        budget_ids=[b.id for b in budgets],
        month_start=month_start,
        month_end=month_end,
    )

    income_base_cache: dict[tuple[date, date, str], int] = {}
    items: list[BudgetEvaluatedOut] = []
    for budget in budgets:
        income_base_cents: int | None = None
        if budget.is_percentage_of_income:
            date_start, date_end = _budget_period_bounds(
                budget,
                month_start,
                month_end,
            )
            cache_key = (date_start, date_end, budget.date_reference)
            if cache_key not in income_base_cache:
                income_base_cache[cache_key] = _compute_income_base_cents(
                    profile_id=profile_id,
                    date_start=date_start,
                    date_end=date_end,
                    date_reference=budget.date_reference,
                    include_pending=include_pending,
                )
            income_base_cents = income_base_cache[cache_key]

        spent_eff, spent_tot = spending_by_budget.get(budget.id, (0, 0))
        items.append(
            _build_evaluated_out(
                budget=budget,
                target_month=target_month,
                spent_effective_cents=spent_eff,
                spent_total_cents=spent_tot,
                income_base_cents=income_base_cents,
            )
        )

    items.sort(
        key=lambda item: (
            0 if item.scope == BudgetScope.GENERAL else 1,
            item.name.casefold(),
            item.id,
        )
    )

    return BudgetsListOut(
        items=items,
        today_marker_percent=_today_marker_for_period(
            resolved_year,
            resolved_month,
        ),
    )


def get_budget_forecast_remaining_cents(
    profile_id: int,
    year: int,
    month: int,
) -> int:
    evaluated = evaluate_budgets(
        profile_id=profile_id,
        year=year,
        month=month,
        budget_type=BudgetType.EXPENSE,
    )
    return sum(
        max(0, item.limit_cents - item.spent_total_cents)
        for item in evaluated.items
        if item.include_in_forecast and not item.ignore_in_breakdown
    )


@transaction.atomic
def create_budget(
    profile_id: int,
    payload: BudgetIn,
    year: int | None = None,
    month: int | None = None,
) -> BudgetEvaluatedOut:
    name = _validate_name(payload.name)
    if payload.budget_type not in VALID_BUDGET_TYPES:
        raise DomainError(
            detail='Tipo de orçamento inválido.',
            code='INVALID_BUDGET_TYPE',
            status_code=400,
        )

    category = _validate_scope_and_category(
        profile_id=profile_id,
        budget_type=payload.budget_type,
        scope=payload.scope,
        category_id=payload.category_id,
    )
    percentage_of_income_bps = _validate_percentage_of_income(
        payload.is_percentage_of_income,
        payload.percentage_of_income_bps,
    )
    if payload.is_percentage_of_income:
        limit_cents = (
            0
            if payload.limit_cents is None
            else _validate_limit_cents(payload.limit_cents)
        )
    else:
        limit_cents = _validate_limit_cents(payload.limit_cents)
    date_reference = _validate_date_reference(payload.date_reference)
    alert_threshold = _validate_alert_threshold(
        payload.alert_threshold_percent
    )
    color = _validate_color(payload.color)
    icon = _validate_icon(payload.icon)
    tag_ids = _validate_tags(profile_id, payload.tag_ids)
    credit_card_ids = _validate_credit_cards(
        profile_id=profile_id,
        budget_type=payload.budget_type,
        credit_card_ids=payload.credit_card_ids,
    )

    start_month: str | None = None
    custom_start_date: date | None = None
    custom_end_date: date | None = None

    if payload.period_type == BudgetPeriodType.MONTHLY:
        if payload.start_month is not None:
            start_month = _validate_month_str(
                payload.start_month,
                'Mês inicial',
            )
        else:
            start_month = _current_month_str()
    elif payload.period_type == BudgetPeriodType.CUSTOM:
        if (
            payload.custom_start_date is None
            or payload.custom_end_date is None
        ):
            raise DomainError(
                detail='Informe as datas inicial e final para o orçamento '
                'personalizado.',
                code='CUSTOM_DATES_REQUIRED',
                status_code=400,
            )
        if payload.custom_end_date < payload.custom_start_date:
            raise DomainError(
                detail='A data final deve ser maior ou igual à data inicial.',
                code='INVALID_DATE_RANGE',
                status_code=400,
            )
        custom_start_date = payload.custom_start_date
        custom_end_date = payload.custom_end_date
    else:
        raise DomainError(
            detail='Periodicidade de orçamento inválida.',
            code='INVALID_PERIOD_TYPE',
            status_code=400,
        )

    budget = Budget.objects.create(
        profile_id=profile_id,
        name=name,
        budget_type=payload.budget_type,
        scope=payload.scope,
        category=category,
        period_type=payload.period_type,
        start_month=start_month,
        custom_start_date=custom_start_date,
        custom_end_date=custom_end_date,
        date_reference=date_reference,
        alert_threshold_percent=alert_threshold,
        include_in_forecast=payload.include_in_forecast,
        color=color,
        icon=icon,
        alert_enabled=payload.alert_enabled,
        show_on_dashboard=payload.show_on_dashboard,
        is_percentage_of_income=payload.is_percentage_of_income,
        percentage_of_income_bps=percentage_of_income_bps,
        include_ignored_transactions=payload.include_ignored_transactions,
        ignore_in_breakdown=payload.ignore_in_breakdown,
        is_archived=False,
        archived_from_month=None,
    )

    BudgetLimitHistory.objects.create(
        budget=budget,
        effective_from_month=start_month or CUSTOM_LIMIT_MONTH,
        limit_cents=limit_cents,
    )
    _replace_budget_tags(budget.id, tag_ids)
    _replace_budget_cards(budget.id, credit_card_ids)

    if year is not None and month is not None:
        eval_year, eval_month = _resolve_period(year, month)
    elif start_month is not None:
        eval_year, eval_month = _parse_month_str(start_month)
    elif custom_start_date is not None:
        eval_year, eval_month = (
            custom_start_date.year,
            custom_start_date.month,
        )
    else:
        eval_year, eval_month = _resolve_period(None, None)

    return _evaluate_single_budget(
        profile_id=profile_id,
        budget_id=budget.id,
        year=eval_year,
        month=eval_month,
    )


@transaction.atomic
def update_budget(
    profile_id: int,
    budget_id: int,
    payload: BudgetPatchIn,
    year: int | None = None,
    month: int | None = None,
) -> BudgetEvaluatedOut:
    budget = _get_budget_or_404(profile_id, budget_id)
    data = payload.model_dump(exclude_unset=True)

    if 'name' in data and data['name'] is not None:
        budget.name = _validate_name(data['name'])

    if 'date_reference' in data and data['date_reference'] is not None:
        budget.date_reference = _validate_date_reference(
            data['date_reference']
        )

    if (
        'alert_threshold_percent' in data
        and data['alert_threshold_percent'] is not None
    ):
        budget.alert_threshold_percent = _validate_alert_threshold(
            data['alert_threshold_percent']
        )

    if (
        'include_in_forecast' in data
        and data['include_in_forecast'] is not None
    ):
        budget.include_in_forecast = bool(data['include_in_forecast'])

    if 'color' in data and data['color'] is not None:
        budget.color = _validate_color(data['color'])

    if 'icon' in data and data['icon'] is not None:
        budget.icon = _validate_icon(data['icon'])

    if 'alert_enabled' in data and data['alert_enabled'] is not None:
        budget.alert_enabled = bool(data['alert_enabled'])

    if 'show_on_dashboard' in data and data['show_on_dashboard'] is not None:
        budget.show_on_dashboard = bool(data['show_on_dashboard'])

    if (
        'include_ignored_transactions' in data
        and data['include_ignored_transactions'] is not None
    ):
        budget.include_ignored_transactions = bool(
            data['include_ignored_transactions']
        )

    if (
        'ignore_in_breakdown' in data
        and data['ignore_in_breakdown'] is not None
    ):
        budget.ignore_in_breakdown = bool(data['ignore_in_breakdown'])

    if 'is_percentage_of_income' in data or 'percentage_of_income_bps' in data:
        next_is_pct = (
            bool(data['is_percentage_of_income'])
            if (
                'is_percentage_of_income' in data
                and data['is_percentage_of_income'] is not None
            )
            else budget.is_percentage_of_income
        )
        next_bps = (
            data['percentage_of_income_bps']
            if 'percentage_of_income_bps' in data
            else budget.percentage_of_income_bps
        )
        budget.percentage_of_income_bps = _validate_percentage_of_income(
            next_is_pct,
            next_bps,
        )
        budget.is_percentage_of_income = next_is_pct

    if 'tag_ids' in data and data['tag_ids'] is not None:
        tag_ids = _validate_tags(profile_id, data['tag_ids'])
        _replace_budget_tags(budget.id, tag_ids)

    if 'credit_card_ids' in data and data['credit_card_ids'] is not None:
        credit_card_ids = _validate_credit_cards(
            profile_id=profile_id,
            budget_type=budget.budget_type,
            credit_card_ids=data['credit_card_ids'],
        )
        _replace_budget_cards(budget.id, credit_card_ids)

    effective_month_for_eval: str | None = None
    if (
        'effective_from_month' in data
        and data['effective_from_month'] is not None
    ):
        effective_month_for_eval = _validate_month_str(
            data['effective_from_month'],
            'Mês de vigência',
        )

    if 'limit_cents' in data and data['limit_cents'] is not None:
        limit_cents = _validate_limit_cents(data['limit_cents'])
        if effective_month_for_eval is not None:
            history_month = effective_month_for_eval
        elif budget.period_type == BudgetPeriodType.CUSTOM:
            history_month = CUSTOM_LIMIT_MONTH
        else:
            history_month = _current_month_str()
            effective_month_for_eval = history_month

        BudgetLimitHistory.objects.update_or_create(
            budget=budget,
            effective_from_month=history_month,
            defaults={'limit_cents': limit_cents},
        )

    budget.save()

    if year is not None and month is not None:
        eval_year, eval_month = _resolve_period(year, month)
    elif effective_month_for_eval is not None:
        eval_year, eval_month = _parse_month_str(effective_month_for_eval)
    elif (
        budget.period_type == BudgetPeriodType.MONTHLY
        and budget.start_month is not None
        and budget.start_month > _current_month_str()
    ):
        eval_year, eval_month = _parse_month_str(budget.start_month)
    else:
        eval_year, eval_month = _resolve_period(None, None)

    return _evaluate_single_budget(
        profile_id=profile_id,
        budget_id=budget.id,
        year=eval_year,
        month=eval_month,
    )


@transaction.atomic
def archive_budget(
    profile_id: int,
    budget_id: int,
    payload: BudgetArchiveIn | None = None,
    year: int | None = None,
    month: int | None = None,
) -> BudgetEvaluatedOut:
    budget = _get_budget_or_404(profile_id, budget_id)
    raw_archived_from = (
        payload.archived_from_month if payload is not None else None
    )

    if raw_archived_from is not None:
        validated_month = _validate_month_str(
            raw_archived_from,
            'Mês de arquivamento',
        )
    else:
        validated_month = None

    if budget.period_type == BudgetPeriodType.MONTHLY:
        budget.archived_from_month = validated_month or _current_month_str()
        budget.is_archived = True
    else:
        budget.is_archived = True

    budget.save(
        update_fields=['is_archived', 'archived_from_month', 'updated_at']
    )

    if year is not None and month is not None:
        eval_year, eval_month = _resolve_period(year, month)
    elif (
        budget.period_type == BudgetPeriodType.MONTHLY
        and budget.archived_from_month is not None
    ):
        eval_year, eval_month = _parse_month_str(budget.archived_from_month)
    else:
        eval_year, eval_month = _resolve_period(None, None)

    return _evaluate_single_budget(
        profile_id=profile_id,
        budget_id=budget.id,
        year=eval_year,
        month=eval_month,
    )


@transaction.atomic
def restore_budget(
    profile_id: int,
    budget_id: int,
    year: int | None = None,
    month: int | None = None,
) -> BudgetEvaluatedOut:
    budget = _get_budget_or_404(profile_id, budget_id)
    budget.is_archived = False
    budget.archived_from_month = None
    budget.save(
        update_fields=['is_archived', 'archived_from_month', 'updated_at']
    )

    eval_year, eval_month = _resolve_period(year, month)
    return _evaluate_single_budget(
        profile_id=profile_id,
        budget_id=budget.id,
        year=eval_year,
        month=eval_month,
    )
