import calendar
from datetime import date, timedelta

from core.exceptions import DomainError
from django.apps import apps as django_apps
from django.db import OperationalError, transaction
from django.db.models import (
    DateField,
    Exists,
    F,
    OuterRef,
    Q,
    QuerySet,
    Sum,
    Value,
)
from django.db.models.functions import Coalesce, ExtractMonth, ExtractYear
from django.utils import timezone

from apps.accounts import services as accounts_services
from apps.cards import services as cards_services
from apps.categories.models import Category
from apps.reports.models import SavedFilter
from apps.reports.schemas import (
    AnalyticsOverviewOut,
    AnalyticsTab,
    BalanceTimelineOut,
    BudgetEvaluatedOut,
    CashFlowPointOut,
    CategoryEvolutionOut,
    CategoryEvolutionPointOut,
    CategoryRankItemOut,
    DashboardKpisOut,
    DashboardOut,
    EvolutionGranularity,
    KpiMetricOut,
    RecurrenceBreakdownOut,
    ReportFilterIn,
    ReportGroupItemOut,
    ReportQueryOut,
    ReportSeriesPointOut,
    SavedFilterIn,
    SavedFilterOut,
    SavedFilterPatchIn,
    TransfersSummaryOut,
)
from apps.transactions import services as tx_services
from apps.transactions.models import (
    RecurrenceType,
    Transaction,
    TransactionTag,
    TransactionType,
)

VALID_DATE_REFERENCES = frozenset({'transaction', 'due', 'effective'})
VALID_ANALYTICS_TABS = frozenset({'expense', 'income', 'other'})
VALID_GRANULARITIES = frozenset({'daily', 'monthly'})

MONTH_LABELS_PT_BR: dict[int, str] = {
    1: 'Jan',
    2: 'Fev',
    3: 'Mar',
    4: 'Abr',
    5: 'Mai',
    6: 'Jun',
    7: 'Jul',
    8: 'Ago',
    9: 'Set',
    10: 'Out',
    11: 'Nov',
    12: 'Dez',
}

REPORT_SORT_MAPPING: dict[str, tuple[str, ...]] = {
    'due_asc': ('date_due', 'id'),
    'due_desc': ('-date_due', '-id'),
    'transaction_desc': ('-date_transaction', '-id'),
    'amount_desc': ('-amount_cents', '-id'),
    'amount_asc': ('amount_cents', 'id'),
}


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


def _validate_date_reference(date_reference: str) -> None:
    if date_reference not in VALID_DATE_REFERENCES:
        raise DomainError(
            detail='Data de referência inválida.',
            code='INVALID_DATE_REFERENCE',
            status_code=400,
        )


def _month_bounds(year: int, month: int) -> tuple[date, date]:
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, 1), date(year, month, last_day)


def _add_months(year: int, month: int, delta: int) -> tuple[int, int]:
    total = year * 12 + (month - 1) + delta
    return total // 12, (total % 12) + 1


def _compute_today_marker_percent(year: int, month: int) -> float | None:
    today = timezone.localdate()
    if today.year != year or today.month != month:
        return None
    last_day = calendar.monthrange(year, month)[1]
    return round((today.day / last_day) * 100, 1)


def _calc_percent(part_cents: int, total_cents: int) -> float:
    if total_cents <= 0:
        return 0.0
    return round((part_cents / total_cents) * 100, 1)


def _calc_vs_previous_percent(
    current_cents: int,
    previous_cents: int,
) -> float | None:
    if previous_cents == 0:
        return None
    return round(
        ((current_cents - previous_cents) / abs(previous_cents)) * 100,
        1,
    )


def _annotate_ref_date(
    qs: QuerySet[Transaction],
    date_reference: str,
) -> QuerySet[Transaction]:
    _validate_date_reference(date_reference)
    if date_reference == 'transaction':
        return qs.annotate(ref_date=F('date_transaction'))
    if date_reference == 'effective':
        return qs.annotate(
            ref_date=Coalesce(
                'date_effective',
                'date_due',
                output_field=DateField(),
            )
        )
    return qs.annotate(ref_date=F('date_due'))


def _filtered_income_expense_qs(
    profile_id: int,
    date_start: date,
    date_end: date,
    tx_types: tuple[str, ...],
    date_reference: str = 'due',
    include_pending: bool = True,
) -> QuerySet[Transaction]:
    allowed = tuple(
        t
        for t in tx_types
        if t in (TransactionType.INCOME, TransactionType.EXPENSE)
    )
    qs = Transaction.objects.filter(
        profile_id=profile_id,
        type__in=allowed,
    )
    if not include_pending:
        qs = qs.filter(is_effective=True)
    qs = _annotate_ref_date(qs, date_reference)
    return qs.filter(ref_date__gte=date_start, ref_date__lte=date_end)


def _empty_recurrence_breakdown() -> RecurrenceBreakdownOut:
    return RecurrenceBreakdownOut(
        total_cents=0,
        fixed_cents=0,
        fixed_percent=0.0,
        installment_cents=0,
        installment_percent=0.0,
        variable_cents=0,
        variable_percent=0.0,
    )


def _aggregate_by_root_category(
    profile_id: int,
    date_start: date,
    date_end: date,
    tx_type: str,
    date_reference: str = 'due',
    include_pending: bool = True,
) -> tuple[list[CategoryRankItemOut], int]:
    qs = _filtered_income_expense_qs(
        profile_id=profile_id,
        date_start=date_start,
        date_end=date_end,
        tx_types=(tx_type,),
        date_reference=date_reference,
        include_pending=include_pending,
    )
    rows = list(
        qs.filter(category_id__isnull=False)
        .annotate(
            root_category_id=Coalesce('category__parent_id', 'category_id')
        )
        .values('root_category_id')
        .annotate(total_cents=Coalesce(Sum('amount_cents'), Value(0)))
        .order_by('-total_cents', 'root_category_id')
    )
    if not rows:
        return [], 0

    root_ids = [int(row['root_category_id']) for row in rows]
    cats_by_id = Category.objects.in_bulk(root_ids)
    grand_total = sum(int(row['total_cents']) for row in rows)

    items: list[CategoryRankItemOut] = []
    for row in rows:
        root_id = int(row['root_category_id'])
        cat = cats_by_id.get(root_id)
        if cat is None:
            continue
        total_cents = int(row['total_cents'])
        items.append(
            CategoryRankItemOut(
                category_id=cat.id,
                name=cat.name,
                icon=cat.icon,
                color=cat.color,
                total_cents=total_cents,
                percent=_calc_percent(total_cents, grand_total),
            )
        )

    items.sort(key=lambda item: (-item.total_cents, item.name.lower()))
    return items, grand_total


def _aggregate_by_recurrence(
    profile_id: int,
    date_start: date,
    date_end: date,
    tx_type: str,
    date_reference: str = 'due',
    include_pending: bool = True,
) -> RecurrenceBreakdownOut:
    qs = _filtered_income_expense_qs(
        profile_id=profile_id,
        date_start=date_start,
        date_end=date_end,
        tx_types=(tx_type,),
        date_reference=date_reference,
        include_pending=include_pending,
    )
    agg = qs.aggregate(
        fixed_cents=Coalesce(
            Sum(
                'amount_cents',
                filter=Q(recurrence_type=RecurrenceType.FIXED),
            ),
            Value(0),
        ),
        installment_cents=Coalesce(
            Sum(
                'amount_cents',
                filter=Q(recurrence_type=RecurrenceType.INSTALLMENT),
            ),
            Value(0),
        ),
        variable_cents=Coalesce(
            Sum(
                'amount_cents',
                filter=Q(recurrence_type=RecurrenceType.VARIABLE),
            ),
            Value(0),
        ),
    )
    fixed_cents = int(agg['fixed_cents'])
    installment_cents = int(agg['installment_cents'])
    variable_cents = int(agg['variable_cents'])
    total_cents = fixed_cents + installment_cents + variable_cents

    return RecurrenceBreakdownOut(
        total_cents=total_cents,
        fixed_cents=fixed_cents,
        fixed_percent=_calc_percent(fixed_cents, total_cents),
        installment_cents=installment_cents,
        installment_percent=_calc_percent(installment_cents, total_cents),
        variable_cents=variable_cents,
        variable_percent=_calc_percent(variable_cents, total_cents),
    )


def _aggregate_income_expense_totals(
    profile_id: int,
    date_start: date,
    date_end: date,
    date_reference: str = 'due',
    include_pending: bool = True,
) -> tuple[int, int]:
    qs = _filtered_income_expense_qs(
        profile_id=profile_id,
        date_start=date_start,
        date_end=date_end,
        tx_types=(TransactionType.INCOME, TransactionType.EXPENSE),
        date_reference=date_reference,
        include_pending=include_pending,
    )
    agg = qs.aggregate(
        income_cents=Coalesce(
            Sum('amount_cents', filter=Q(type=TransactionType.INCOME)),
            Value(0),
        ),
        expense_cents=Coalesce(
            Sum('amount_cents', filter=Q(type=TransactionType.EXPENSE)),
            Value(0),
        ),
    )
    return int(agg['income_cents']), int(agg['expense_cents'])


def _build_cash_flow_6_months(
    profile_id: int,
    year: int,
    month: int,
    date_reference: str = 'due',
    include_pending: bool = True,
) -> list[CashFlowPointOut]:
    months = [_add_months(year, month, offset) for offset in range(-5, 1)]
    first_year, first_month = months[0]
    range_start = date(first_year, first_month, 1)
    _, range_end = _month_bounds(year, month)

    qs = _filtered_income_expense_qs(
        profile_id=profile_id,
        date_start=range_start,
        date_end=range_end,
        tx_types=(TransactionType.INCOME, TransactionType.EXPENSE),
        date_reference=date_reference,
        include_pending=include_pending,
    )
    rows = (
        qs.annotate(
            ref_year=ExtractYear('ref_date'),
            ref_month=ExtractMonth('ref_date'),
        )
        .values('ref_year', 'ref_month')
        .annotate(
            income_cents=Coalesce(
                Sum('amount_cents', filter=Q(type=TransactionType.INCOME)),
                Value(0),
            ),
            expense_cents=Coalesce(
                Sum('amount_cents', filter=Q(type=TransactionType.EXPENSE)),
                Value(0),
            ),
        )
    )
    totals_by_ym: dict[tuple[int, int], tuple[int, int]] = {
        (int(row['ref_year']), int(row['ref_month'])): (
            int(row['income_cents']),
            int(row['expense_cents']),
        )
        for row in rows
    }

    points: list[CashFlowPointOut] = []
    for y, m in months:
        income_cents, expense_cents = totals_by_ym.get((y, m), (0, 0))
        points.append(
            CashFlowPointOut(
                label=MONTH_LABELS_PT_BR[m],
                income_cents=income_cents,
                expense_cents=expense_cents,
                balance_cents=income_cents - expense_cents,
            )
        )
    return points


def _evaluate_expense_budgets(
    profile_id: int,
    year: int,
    month: int,
) -> tuple[list[BudgetEvaluatedOut], float | None]:
    if not django_apps.is_installed('apps.budgets'):
        return [], _compute_today_marker_percent(year, month)

    try:
        from apps.budgets.services import evaluate_budgets
    except ImportError:
        return [], _compute_today_marker_percent(year, month)

    try:
        result = evaluate_budgets(
            profile_id=profile_id,
            year=year,
            month=month,
            budget_type='expense',
        )
    except OperationalError:
        return [], _compute_today_marker_percent(year, month)

    return list(result.items), result.today_marker_percent


def _get_budget_forecast_remaining_cents(
    profile_id: int,
    year: int,
    month: int,
) -> int:
    if not django_apps.is_installed('apps.budgets'):
        return 0

    try:
        from apps.budgets.services import get_budget_forecast_remaining_cents
    except ImportError:
        return 0

    try:
        value = int(
            get_budget_forecast_remaining_cents(
                profile_id=profile_id,
                year=year,
                month=month,
            )
        )
    except OperationalError:
        return 0

    return max(0, value)


def get_dashboard(
    profile_id: int,
    year: int | None = None,
    month: int | None = None,
    date_reference: str = 'due',
    include_pending: bool = True,
) -> DashboardOut:
    resolved_year, resolved_month = _resolve_period(year, month)
    _validate_date_reference(date_reference)

    month_start, month_end = _month_bounds(resolved_year, resolved_month)
    tx_services.ensure_materialized(
        profile_id=profile_id, up_to_date=month_end
    )

    prev_year, prev_month = _add_months(resolved_year, resolved_month, -1)
    prev_start, prev_end = _month_bounds(prev_year, prev_month)

    accounts_curr = accounts_services.list_accounts(
        profile_id=profile_id,
        year=resolved_year,
        month=resolved_month,
        include_archived=False,
    )
    cards_curr = cards_services.list_cards(
        profile_id=profile_id,
        year=resolved_year,
        month=resolved_month,
        include_archived=False,
    )

    if prev_year >= 2000:
        accounts_prev = accounts_services.list_accounts(
            profile_id=profile_id,
            year=prev_year,
            month=prev_month,
            include_archived=False,
        )
        cards_prev = cards_services.list_cards(
            profile_id=profile_id,
            year=prev_year,
            month=prev_month,
            include_archived=False,
        )
        prev_accounts_balance = accounts_prev.totals.current_balance_cents
        prev_invoices_total = cards_prev.totals.total_invoices_cents
    else:
        prev_accounts_balance = 0
        prev_invoices_total = 0

    curr_received, curr_spent = _aggregate_income_expense_totals(
        profile_id=profile_id,
        date_start=month_start,
        date_end=month_end,
        date_reference=date_reference,
        include_pending=include_pending,
    )
    prev_received, prev_spent = _aggregate_income_expense_totals(
        profile_id=profile_id,
        date_start=prev_start,
        date_end=prev_end,
        date_reference=date_reference,
        include_pending=include_pending,
    )

    opening_cents = sum(
        acc.opening_balance_cents
        for acc in accounts_curr.items
        if acc.include_in_balance
    )
    current_cents = accounts_curr.totals.current_balance_cents
    budgets_items, today_marker_percent = _evaluate_expense_budgets(
        profile_id=profile_id,
        year=resolved_year,
        month=resolved_month,
    )
    budget_forecast_remaining = sum(
        max(0, item.limit_cents - item.spent_total_cents)
        for item in budgets_items
        if item.include_in_forecast
    )
    projected_cents = (
        accounts_curr.totals.projected_balance_cents
        - budget_forecast_remaining
    )

    balance_timeline = BalanceTimelineOut(
        opening_cents=opening_cents,
        current_cents=current_cents,
        projected_cents=projected_cents,
    )

    curr_invoices_total = cards_curr.totals.total_invoices_cents
    kpis = DashboardKpisOut(
        accounts_balance=KpiMetricOut(
            amount_cents=current_cents,
            vs_previous_month_percent=_calc_vs_previous_percent(
                current_cents,
                prev_accounts_balance,
            ),
        ),
        total_received=KpiMetricOut(
            amount_cents=curr_received,
            vs_previous_month_percent=_calc_vs_previous_percent(
                curr_received,
                prev_received,
            ),
        ),
        total_spent=KpiMetricOut(
            amount_cents=curr_spent,
            vs_previous_month_percent=_calc_vs_previous_percent(
                curr_spent,
                prev_spent,
            ),
        ),
        total_invoices=KpiMetricOut(
            amount_cents=curr_invoices_total,
            vs_previous_month_percent=_calc_vs_previous_percent(
                curr_invoices_total,
                prev_invoices_total,
            ),
        ),
    )

    all_expense_categories, _ = _aggregate_by_root_category(
        profile_id=profile_id,
        date_start=month_start,
        date_end=month_end,
        tx_type=TransactionType.EXPENSE,
        date_reference=date_reference,
        include_pending=include_pending,
    )
    category_ranking = all_expense_categories[:5]
    category_ranking_total_cents = sum(
        item.total_cents for item in category_ranking
    )

    expenses_by_recurrence = _aggregate_by_recurrence(
        profile_id=profile_id,
        date_start=month_start,
        date_end=month_end,
        tx_type=TransactionType.EXPENSE,
        date_reference=date_reference,
        include_pending=include_pending,
    )

    cash_flow = _build_cash_flow_6_months(
        profile_id=profile_id,
        year=resolved_year,
        month=resolved_month,
        date_reference=date_reference,
        include_pending=include_pending,
    )

    transfers_raw = accounts_services.get_transfers_summary(
        profile_id=profile_id,
        date_start=month_start,
        date_end=month_end,
        date_reference=date_reference,
        include_pending=include_pending,
    )
    transfers_summary = TransfersSummaryOut(
        saved_cents=transfers_raw['saved_cents'],
        withdrawal_cents=transfers_raw['withdrawal_cents'],
        neutral_transfer_cents=transfers_raw['neutral_transfer_cents'],
    )

    return DashboardOut(
        year=resolved_year,
        month=resolved_month,
        balance_timeline=balance_timeline,
        kpis=kpis,
        category_ranking=category_ranking,
        category_ranking_total_cents=category_ranking_total_cents,
        budgets=budgets_items,
        today_marker_percent=today_marker_percent,
        expenses_by_recurrence=expenses_by_recurrence,
        accounts=accounts_curr.items,
        accounts_totals=accounts_curr.totals,
        cash_flow=cash_flow,
        transfers_summary=transfers_summary,
    )


def get_analytics_overview(
    profile_id: int,
    year: int | None = None,
    month: int | None = None,
    tab: AnalyticsTab = 'expense',
    date_reference: str = 'due',
    include_pending: bool = True,
) -> AnalyticsOverviewOut:
    resolved_year, resolved_month = _resolve_period(year, month)
    _validate_date_reference(date_reference)
    if tab not in VALID_ANALYTICS_TABS:
        raise DomainError(
            detail='Aba de gráficos inválida.',
            code='INVALID_ANALYTICS_TAB',
            status_code=400,
        )

    month_start, month_end = _month_bounds(resolved_year, resolved_month)
    tx_services.ensure_materialized(
        profile_id=profile_id, up_to_date=month_end
    )

    transfers_raw = accounts_services.get_transfers_summary(
        profile_id=profile_id,
        date_start=month_start,
        date_end=month_end,
        date_reference=date_reference,
        include_pending=include_pending,
    )
    transfers_summary = TransfersSummaryOut(
        saved_cents=transfers_raw['saved_cents'],
        withdrawal_cents=transfers_raw['withdrawal_cents'],
        neutral_transfer_cents=transfers_raw['neutral_transfer_cents'],
    )

    if tab == 'other':
        cash_flow = _build_cash_flow_6_months(
            profile_id=profile_id,
            year=resolved_year,
            month=resolved_month,
            date_reference=date_reference,
            include_pending=include_pending,
        )
        current_balance = cash_flow[-1].balance_cents if cash_flow else 0
        return AnalyticsOverviewOut(
            year=resolved_year,
            month=resolved_month,
            tab=tab,
            total_cents=current_balance,
            category_ranking=[],
            all_categories=[],
            recurrence_breakdown=_empty_recurrence_breakdown(),
            default_category_id=None,
            cash_flow=cash_flow,
            transfers_summary=transfers_summary,
        )

    all_categories, _ = _aggregate_by_root_category(
        profile_id=profile_id,
        date_start=month_start,
        date_end=month_end,
        tx_type=tab,
        date_reference=date_reference,
        include_pending=include_pending,
    )
    recurrence_breakdown = _aggregate_by_recurrence(
        profile_id=profile_id,
        date_start=month_start,
        date_end=month_end,
        tx_type=tab,
        date_reference=date_reference,
        include_pending=include_pending,
    )
    category_ranking = all_categories[:5]
    default_category_id = (
        all_categories[0].category_id if all_categories else None
    )

    return AnalyticsOverviewOut(
        year=resolved_year,
        month=resolved_month,
        tab=tab,
        total_cents=recurrence_breakdown.total_cents,
        category_ranking=category_ranking,
        all_categories=all_categories,
        recurrence_breakdown=recurrence_breakdown,
        default_category_id=default_category_id,
        cash_flow=[],
        transfers_summary=transfers_summary,
    )


def get_category_evolution(
    profile_id: int,
    category_id: int,
    year: int | None = None,
    month: int | None = None,
    granularity: EvolutionGranularity = 'daily',
    include_subcategories: bool = True,
    date_reference: str = 'due',
    include_pending: bool = True,
) -> CategoryEvolutionOut:
    resolved_year, resolved_month = _resolve_period(year, month)
    _validate_date_reference(date_reference)
    if granularity not in VALID_GRANULARITIES:
        raise DomainError(
            detail='Granularidade inválida.',
            code='INVALID_GRANULARITY',
            status_code=400,
        )

    category = Category.objects.filter(
        pk=category_id,
        profile_id=profile_id,
    ).first()
    if category is None:
        raise DomainError(
            detail='Categoria não encontrada.',
            code='CATEGORY_NOT_FOUND',
            status_code=404,
        )

    if include_subcategories and category.parent_id is None:
        sub_cats = list(
            Category.objects.filter(
                profile_id=profile_id,
                parent_id=category.id,
            ).order_by('name')
        )
        target_cat_ids = [category.id] + [sub.id for sub in sub_cats]
        cats_by_id = {category.id: category, **{s.id: s for s in sub_cats}}
    else:
        target_cat_ids = [category.id]
        cats_by_id = {category.id: category}

    if granularity == 'daily':
        range_start, range_end = _month_bounds(resolved_year, resolved_month)
    else:
        range_start = date(resolved_year, 1, 1)
        range_end = date(resolved_year, 12, 31)

    tx_services.ensure_materialized(
        profile_id=profile_id, up_to_date=range_end
    )

    qs = _filtered_income_expense_qs(
        profile_id=profile_id,
        date_start=range_start,
        date_end=range_end,
        tx_types=(category.type,),
        date_reference=date_reference,
        include_pending=include_pending,
    ).filter(category_id__in=target_cat_ids)

    series: list[CategoryEvolutionPointOut] = []
    if granularity == 'daily':
        day_rows = qs.values('ref_date').annotate(
            total_cents=Coalesce(Sum('amount_cents'), Value(0))
        )
        totals_by_date: dict[date, int] = {
            row['ref_date']: int(row['total_cents']) for row in day_rows
        }
        last_day = calendar.monthrange(resolved_year, resolved_month)[1]
        for day in range(1, last_day + 1):
            curr_date = date(resolved_year, resolved_month, day)
            series.append(
                CategoryEvolutionPointOut(
                    label=f'{day:02d}',
                    period=curr_date.isoformat(),
                    total_cents=totals_by_date.get(curr_date, 0),
                )
            )
    else:
        month_rows = (
            qs.annotate(ref_month=ExtractMonth('ref_date'))
            .values('ref_month')
            .annotate(total_cents=Coalesce(Sum('amount_cents'), Value(0)))
        )
        totals_by_month: dict[int, int] = {
            int(row['ref_month']): int(row['total_cents'])
            for row in month_rows
        }
        for m in range(1, 13):
            series.append(
                CategoryEvolutionPointOut(
                    label=MONTH_LABELS_PT_BR[m],
                    period=f'{resolved_year:04d}-{m:02d}',
                    total_cents=totals_by_month.get(m, 0),
                )
            )

    total_cents = sum(point.total_cents for point in series)

    subcategories_out: list[CategoryRankItemOut] = []
    if include_subcategories and category.parent_id is None:
        sub_rows = list(
            qs.values('category_id')
            .annotate(total_cents=Coalesce(Sum('amount_cents'), Value(0)))
            .order_by('-total_cents', 'category_id')
        )
        sub_grand_total = sum(int(row['total_cents']) for row in sub_rows)
        for row in sub_rows:
            cat_id = int(row['category_id'])
            cat_obj = cats_by_id.get(cat_id)
            if cat_obj is None:
                continue
            sub_total = int(row['total_cents'])
            subcategories_out.append(
                CategoryRankItemOut(
                    category_id=cat_obj.id,
                    name=cat_obj.name,
                    icon=cat_obj.icon,
                    color=cat_obj.color,
                    total_cents=sub_total,
                    percent=_calc_percent(sub_total, sub_grand_total),
                )
            )
        subcategories_out.sort(
            key=lambda item: (-item.total_cents, item.name.lower())
        )

    return CategoryEvolutionOut(
        category_id=category.id,
        category_name=category.name,
        category_icon=category.icon,
        category_color=category.color,
        granularity=granularity,
        total_cents=total_cents,
        series=series,
        subcategories=subcategories_out,
    )


def _group_transactions(
    transactions: list[Transaction],
    group_by: str,
) -> list[ReportGroupItemOut]:
    if group_by == 'none' or not transactions:
        return []

    buckets: dict[str, dict[str, object]] = {}

    def _add_to_bucket(
        key: str,
        label: str,
        icon: str | None,
        color: str | None,
        amount_cents: int,
    ) -> None:
        entry = buckets.get(key)
        if entry is None:
            buckets[key] = {
                'key': key,
                'label': label,
                'icon': icon,
                'color': color,
                'total_cents': amount_cents,
                'transaction_count': 1,
            }
        else:
            entry['total_cents'] = int(entry['total_cents']) + amount_cents
            entry['transaction_count'] = int(entry['transaction_count']) + 1

    for tx in transactions:
        if group_by == 'category':
            cat = tx.category
            root = cat.parent if (cat is not None and cat.parent) else cat
            if root is not None:
                _add_to_bucket(
                    key=f'category:{root.id}',
                    label=root.name,
                    icon=root.icon,
                    color=root.color,
                    amount_cents=tx.amount_cents,
                )
            else:
                _add_to_bucket(
                    key='category:none',
                    label='Sem categoria',
                    icon=None,
                    color=None,
                    amount_cents=tx.amount_cents,
                )
        elif group_by == 'subcategory':
            cat = tx.category
            if cat is not None:
                _add_to_bucket(
                    key=f'subcategory:{cat.id}',
                    label=cat.name,
                    icon=cat.icon,
                    color=cat.color,
                    amount_cents=tx.amount_cents,
                )
            else:
                _add_to_bucket(
                    key='subcategory:none',
                    label='Sem categoria',
                    icon=None,
                    color=None,
                    amount_cents=tx.amount_cents,
                )
        elif group_by == 'account':
            acc = tx.account
            if acc is not None:
                _add_to_bucket(
                    key=f'account:{acc.id}',
                    label=acc.name,
                    icon=acc.icon,
                    color=acc.color,
                    amount_cents=tx.amount_cents,
                )
            else:
                _add_to_bucket(
                    key='account:card',
                    label='Cartão de crédito',
                    icon='credit-card',
                    color='#7C3AED',
                    amount_cents=tx.amount_cents,
                )
        elif group_by == 'card':
            card = tx.credit_card
            if card is not None:
                _add_to_bucket(
                    key=f'card:{card.id}',
                    label=card.name,
                    icon=card.icon,
                    color=card.color,
                    amount_cents=tx.amount_cents,
                )
            else:
                _add_to_bucket(
                    key='card:debit',
                    label='Conta / Débito',
                    icon='landmark',
                    color='#64748B',
                    amount_cents=tx.amount_cents,
                )
        elif group_by == 'tag':
            tx_tags = list(tx.tags.all())
            if tx_tags:
                for tag in tx_tags:
                    _add_to_bucket(
                        key=f'tag:{tag.id}',
                        label=tag.name,
                        icon='tag',
                        color=tag.color,
                        amount_cents=tx.amount_cents,
                    )
            else:
                _add_to_bucket(
                    key='tag:none',
                    label='Sem tag',
                    icon='tag',
                    color='#94A3B8',
                    amount_cents=tx.amount_cents,
                )

    grand_total = sum(int(b['total_cents']) for b in buckets.values())
    items = [
        ReportGroupItemOut(
            key=str(b['key']),
            label=str(b['label']),
            icon=b['icon'] if isinstance(b['icon'], str) else None,
            color=b['color'] if isinstance(b['color'], str) else None,
            total_cents=int(b['total_cents']),
            percent=_calc_percent(int(b['total_cents']), grand_total),
            transaction_count=int(b['transaction_count']),
        )
        for b in buckets.values()
    ]
    items.sort(key=lambda item: (-item.total_cents, item.label.lower()))
    return items


def _build_report_series(
    transactions: list[Transaction],
    date_start: date,
    date_end: date,
    chart_type: str,
) -> list[ReportSeriesPointOut]:
    range_days = (date_end - date_start).days + 1
    if chart_type == 'monthly_evolution':
        use_monthly = True
    elif chart_type == 'daily_evolution':
        use_monthly = False
    else:
        use_monthly = range_days > 62

    if use_monthly:
        totals_by_ym: dict[tuple[int, int], list[int]] = {}
        for tx in transactions:
            ref_date: date = tx.ref_date
            key = (ref_date.year, ref_date.month)
            pair = totals_by_ym.setdefault(key, [0, 0])
            if tx.type == TransactionType.INCOME:
                pair[0] += tx.amount_cents
            elif tx.type == TransactionType.EXPENSE:
                pair[1] += tx.amount_cents

        series: list[ReportSeriesPointOut] = []
        curr_y, curr_m = date_start.year, date_start.month
        end_ym = (date_end.year, date_end.month)
        while (curr_y, curr_m) <= end_ym:
            inc, exp = totals_by_ym.get((curr_y, curr_m), [0, 0])
            series.append(
                ReportSeriesPointOut(
                    period=f'{curr_y:04d}-{curr_m:02d}',
                    income_cents=inc,
                    expense_cents=exp,
                    net_cents=inc - exp,
                )
            )
            curr_y, curr_m = _add_months(curr_y, curr_m, 1)
        return series

    totals_by_day: dict[date, list[int]] = {}
    for tx in transactions:
        ref_date = tx.ref_date
        pair = totals_by_day.setdefault(ref_date, [0, 0])
        if tx.type == TransactionType.INCOME:
            pair[0] += tx.amount_cents
        elif tx.type == TransactionType.EXPENSE:
            pair[1] += tx.amount_cents

    series = []
    curr = date_start
    while curr <= date_end:
        inc, exp = totals_by_day.get(curr, [0, 0])
        series.append(
            ReportSeriesPointOut(
                period=curr.isoformat(),
                income_cents=inc,
                expense_cents=exp,
                net_cents=inc - exp,
            )
        )
        curr += timedelta(days=1)
    return series


def execute_report_query(
    profile_id: int,
    payload: ReportFilterIn,
) -> ReportQueryOut:
    if payload.date_end < payload.date_start:
        raise DomainError(
            detail='A data final deve ser maior ou igual à data inicial.',
            code='INVALID_DATE_RANGE',
            status_code=400,
        )
    _validate_date_reference(payload.date_reference)

    tx_services.ensure_materialized(
        profile_id=profile_id,
        up_to_date=payload.date_end,
    )

    if payload.report_type == 'expense':
        allowed_types: tuple[str, ...] = (TransactionType.EXPENSE,)
    elif payload.report_type == 'income':
        allowed_types = (TransactionType.INCOME,)
    else:
        allowed_types = (TransactionType.INCOME, TransactionType.EXPENSE)

    qs = tx_services._base_tx_queryset(profile_id).filter(
        type__in=allowed_types
    )
    qs = _annotate_ref_date(qs, payload.date_reference).filter(
        ref_date__gte=payload.date_start,
        ref_date__lte=payload.date_end,
    )

    if payload.status == 'effective':
        qs = qs.filter(is_effective=True)
    elif payload.status == 'pending':
        if not payload.include_pending:
            qs = qs.none()
        else:
            qs = qs.filter(is_effective=False)
    elif not payload.include_pending:
        qs = qs.filter(is_effective=True)

    if payload.recurrence_types:
        qs = qs.filter(recurrence_type__in=payload.recurrence_types)

    if payload.category_ids:
        expanded_ids = set(payload.category_ids)
        child_ids = Category.objects.filter(
            profile_id=profile_id,
            parent_id__in=expanded_ids,
        ).values_list('id', flat=True)
        expanded_ids.update(child_ids)
        qs = qs.filter(category_id__in=expanded_ids)

    if payload.tag_ids:
        qs = qs.filter(
            Exists(
                TransactionTag.objects.filter(
                    transaction_id=OuterRef('pk'),
                    tag_id__in=payload.tag_ids,
                )
            )
        )

    if payload.account_ids and payload.credit_card_ids:
        qs = qs.filter(
            Q(account_id__in=payload.account_ids)
            | Q(credit_card_id__in=payload.credit_card_ids)
        )
    elif payload.account_ids:
        qs = qs.filter(account_id__in=payload.account_ids)
    elif payload.credit_card_ids:
        qs = qs.filter(credit_card_id__in=payload.credit_card_ids)

    if payload.debit_only:
        qs = qs.filter(credit_card_id__isnull=True)

    order_fields = REPORT_SORT_MAPPING.get(payload.sort_by, ('date_due', 'id'))
    tx_list = list(qs.order_by(*order_fields))

    total_income_cents = sum(
        tx.amount_cents for tx in tx_list if tx.type == TransactionType.INCOME
    )
    total_expense_cents = sum(
        tx.amount_cents for tx in tx_list if tx.type == TransactionType.EXPENSE
    )

    if payload.report_type == 'expense':
        total_cents = total_expense_cents
    elif payload.report_type == 'income':
        total_cents = total_income_cents
    else:
        total_cents = total_income_cents - total_expense_cents

    transfers_raw = accounts_services.get_transfers_summary(
        profile_id=profile_id,
        date_start=payload.date_start,
        date_end=payload.date_end,
        date_reference=payload.date_reference,
        include_pending=(
            payload.include_pending and payload.status != 'effective'
        ),
    )

    groups = _group_transactions(tx_list, payload.group_by)
    series = _build_report_series(
        transactions=tx_list,
        date_start=payload.date_start,
        date_end=payload.date_end,
        chart_type=payload.chart_type,
    )
    serialized_transactions = [
        tx_services._serialize_transaction(tx) for tx in tx_list
    ]

    return ReportQueryOut(
        total_cents=total_cents,
        total_income_cents=total_income_cents,
        total_expense_cents=total_expense_cents,
        saved_cents=transfers_raw['saved_cents'],
        withdrawal_cents=transfers_raw['withdrawal_cents'],
        groups=groups,
        series=series,
        transactions=serialized_transactions,
    )


def _validate_saved_filter_name(
    profile_id: int,
    raw_name: str | None,
    exclude_id: int | None = None,
) -> str:
    name = raw_name.strip() if raw_name is not None else ''
    if not name:
        raise DomainError(
            detail='O nome do filtro salvo é obrigatório.',
            code='INVALID_SAVED_FILTER_NAME',
            status_code=400,
        )
    if len(name) > 100:
        raise DomainError(
            detail='O nome do filtro deve ter no máximo 100 caracteres.',
            code='INVALID_SAVED_FILTER_NAME',
            status_code=400,
        )
    qs = SavedFilter.objects.filter(
        profile_id=profile_id,
        name__iexact=name,
    )
    if exclude_id is not None:
        qs = qs.exclude(pk=exclude_id)
    if qs.exists():
        raise DomainError(
            detail='Já existe um filtro salvo com este nome neste perfil.',
            code='DUPLICATE_SAVED_FILTER_NAME',
            status_code=409,
        )
    return name


def _validate_and_dump_filter_config(config: ReportFilterIn) -> str:
    if config.date_end < config.date_start:
        raise DomainError(
            detail='A data final deve ser maior ou igual à data inicial.',
            code='INVALID_DATE_RANGE',
            status_code=400,
        )
    validated = ReportFilterIn.model_validate(config.model_dump())
    return validated.model_dump_json()


def _serialize_saved_filter(saved_filter: SavedFilter) -> SavedFilterOut:
    filter_config = ReportFilterIn.model_validate_json(
        saved_filter.filter_config_json
    )
    return SavedFilterOut(
        id=saved_filter.id,
        name=saved_filter.name,
        report_type=saved_filter.report_type,
        filter_config=filter_config,
        is_favorite=saved_filter.is_favorite,
        created_at=saved_filter.created_at,
    )


def _get_saved_filter_or_404(
    profile_id: int,
    filter_id: int,
) -> SavedFilter:
    saved_filter = SavedFilter.objects.filter(
        pk=filter_id,
        profile_id=profile_id,
    ).first()
    if saved_filter is None:
        raise DomainError(
            detail='Filtro salvo não encontrado.',
            code='SAVED_FILTER_NOT_FOUND',
            status_code=404,
        )
    return saved_filter


def list_saved_filters(profile_id: int) -> list[SavedFilterOut]:
    qs = SavedFilter.objects.filter(profile_id=profile_id).order_by(
        '-is_favorite',
        'name',
        'id',
    )
    return [_serialize_saved_filter(item) for item in qs]


@transaction.atomic
def create_saved_filter(
    profile_id: int,
    payload: SavedFilterIn,
) -> SavedFilterOut:
    name = _validate_saved_filter_name(profile_id, payload.name)
    config_json = _validate_and_dump_filter_config(payload.filter_config)
    saved_filter = SavedFilter.objects.create(
        profile_id=profile_id,
        name=name,
        report_type=payload.report_type,
        filter_config_json=config_json,
        is_favorite=payload.is_favorite,
    )
    return _serialize_saved_filter(saved_filter)


@transaction.atomic
def update_saved_filter(
    profile_id: int,
    filter_id: int,
    payload: SavedFilterPatchIn,
) -> SavedFilterOut:
    saved_filter = _get_saved_filter_or_404(profile_id, filter_id)
    data = payload.model_dump(exclude_unset=True)

    if 'name' in data:
        saved_filter.name = _validate_saved_filter_name(
            profile_id=profile_id,
            raw_name=data['name'],
            exclude_id=saved_filter.pk,
        )

    if 'report_type' in data and data['report_type'] is not None:
        saved_filter.report_type = data['report_type']

    if 'filter_config' in data and payload.filter_config is not None:
        saved_filter.filter_config_json = _validate_and_dump_filter_config(
            payload.filter_config
        )

    if 'is_favorite' in data and data['is_favorite'] is not None:
        saved_filter.is_favorite = data['is_favorite']

    saved_filter.save()
    return _serialize_saved_filter(saved_filter)


@transaction.atomic
def delete_saved_filter(profile_id: int, filter_id: int) -> None:
    saved_filter = _get_saved_filter_or_404(profile_id, filter_id)
    saved_filter.delete()
