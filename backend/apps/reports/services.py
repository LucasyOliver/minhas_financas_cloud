import calendar
import csv
import io
from datetime import date, timedelta

from core.exceptions import DomainError
from django.apps import apps as django_apps
from django.db import OperationalError, connection, transaction
from django.db.models import (
    BigIntegerField,
    Count,
    DateField,
    Exists,
    F,
    OuterRef,
    Q,
    QuerySet,
    Sum,
    Value,
)
from django.db.models.functions import Coalesce, ExtractMonth
from django.http import HttpResponse
from django.utils import timezone

from apps.accounts import services as accounts_services
from apps.accounts.models import Account
from apps.cards import services as cards_services
from apps.cards.models import InvoiceStatus
from apps.cards.schemas import CardsListOut
from apps.categories.models import Category
from apps.profiles import services as profile_services
from apps.profiles.schemas import BalanceConfigOut
from apps.reports.models import SavedFilter
from apps.reports.schemas import (
    AnalyticsOverviewOut,
    AnalyticsTab,
    BalanceBreakdownOut,
    BalanceTimelineOut,
    BudgetEvaluatedOut,
    CardMiniInvoiceStatus,
    CardMiniSummaryOut,
    CashFlowPointOut,
    CategoryEvolutionOut,
    CategoryEvolutionPointOut,
    CategoryRankItemOut,
    DashboardCardsTotalsOut,
    DashboardKpisOut,
    DashboardOut,
    EvolutionGranularity,
    ExpenseInsightsOut,
    GoalDashboardMiniOut,
    GoalsDashboardSummaryOut,
    KpiMetricOut,
    RecurrenceBreakdownOut,
    ReportComparisonOut,
    ReportFilterIn,
    ReportGroupItemOut,
    ReportQueryOut,
    ReportSeriesPointOut,
    SavedFilterIn,
    SavedFilterOut,
    SavedFilterPatchIn,
    SavingsSummaryOut,
    SparklinePointOut,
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

WEEKDAY_LABELS_PT_BR: dict[int, str] = {
    0: 'Seg',
    1: 'Ter',
    2: 'Qua',
    3: 'Qui',
    4: 'Sex',
    5: 'Sáb',
    6: 'Dom',
}


def _coerce_date(value: date | str) -> date:
    if isinstance(value, date):
        return value
    return date.fromisoformat(str(value)[:10])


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
    exclude_ignored: bool = True,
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
    if exclude_ignored:
        qs = qs.filter(ignore_in_totals=False)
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


def _aggregate_income_expense_summary(
    profile_id: int,
    date_start: date,
    date_end: date,
    date_reference: str = 'due',
    include_pending: bool = True,
) -> tuple[int, int, int, int]:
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
        income_count=Count('id', filter=Q(type=TransactionType.INCOME)),
        expense_count=Count('id', filter=Q(type=TransactionType.EXPENSE)),
    )
    return (
        int(agg['income_cents']),
        int(agg['expense_cents']),
        int(agg['income_count']),
        int(agg['expense_count']),
    )


def _build_savings_summary(
    income_cents: int,
    expense_cents: int,
    income_count: int,
    expense_count: int,
) -> SavingsSummaryOut:
    saved_cents = income_cents - expense_cents
    savings_rate_percent = (
        round((saved_cents / income_cents) * 100, 2)
        if income_cents > 0
        else 0.0
    )
    return SavingsSummaryOut(
        income_cents=income_cents,
        expense_cents=expense_cents,
        saved_cents=saved_cents,
        savings_rate_percent=savings_rate_percent,
        income_count=income_count,
        expense_count=expense_count,
    )


def _map_card_mini_invoice_status(
    invoice_id: int | None,
    status: str,
    gross_cents: int,
    refunds_cents: int,
    net_due_cents: int,
    paid_cents: int,
) -> CardMiniInvoiceStatus:
    if invoice_id is None:
        return 'none'
    if status == InvoiceStatus.PARTIALLY_PAID:
        return 'partial'
    if (
        status == InvoiceStatus.OPEN
        and gross_cents == 0
        and refunds_cents == 0
        and net_due_cents == 0
        and paid_cents == 0
    ):
        return 'none'
    if status in (
        InvoiceStatus.OPEN,
        InvoiceStatus.CLOSED,
        InvoiceStatus.PAID,
    ):
        return status  # type: ignore[return-value]
    return 'none'


def _build_cards_totals(cards_curr: CardsListOut) -> DashboardCardsTotalsOut:
    cards_mini: list[CardMiniSummaryOut] = []
    for item in cards_curr.items:
        inv = item.invoice
        invoice_status = _map_card_mini_invoice_status(
            invoice_id=inv.id,
            status=inv.status,
            gross_cents=inv.gross_cents,
            refunds_cents=inv.refunds_cents,
            net_due_cents=inv.net_due_cents,
            paid_cents=inv.paid_cents,
        )
        cards_mini.append(
            CardMiniSummaryOut(
                id=item.id,
                name=item.name,
                brand=item.brand,
                institution=item.institution or '',
                icon=item.icon,
                color=item.color,
                credit_limit_cents=item.credit_limit_cents,
                used_limit_cents=item.open_amount_cents,
                available_limit_cents=item.available_limit_cents,
                invoice_total_cents=inv.net_due_cents,
                invoice_unpaid_cents=item.current_invoice_open_cents,
                invoice_status=invoice_status,
            )
        )

    total_limit_cents = sum(c.credit_limit_cents for c in cards_mini)
    used_limit_cents = sum(c.used_limit_cents for c in cards_mini)
    available_limit_cents = max(0, total_limit_cents - used_limit_cents)
    utilization_percent = (
        round((used_limit_cents / total_limit_cents) * 100, 2)
        if total_limit_cents > 0
        else 0.0
    )
    current_month_invoices_cents = sum(
        c.invoice_total_cents for c in cards_mini
    )
    unpaid_invoices_cents = sum(c.invoice_unpaid_cents for c in cards_mini)

    return DashboardCardsTotalsOut(
        active_cards_count=len(cards_mini),
        total_limit_cents=total_limit_cents,
        used_limit_cents=used_limit_cents,
        available_limit_cents=available_limit_cents,
        utilization_percent=utilization_percent,
        current_month_invoices_cents=current_month_invoices_cents,
        unpaid_invoices_cents=unpaid_invoices_cents,
        cards=cards_mini,
    )


def _build_expense_insights(
    profile_id: int,
    year: int,
    month: int,
    date_reference: str = 'due',
    include_pending: bool = True,
) -> ExpenseInsightsOut:
    today = timezone.localdate()
    month_start, month_end = _month_bounds(year, month)
    is_current_month = year == today.year and month == today.month
    reference_date = today if is_current_month else month_end
    yesterday = reference_date - timedelta(days=1)

    this_week_start = reference_date - timedelta(days=reference_date.weekday())
    this_week_end = this_week_start + timedelta(days=6)
    prev_week_start = this_week_start - timedelta(days=7)
    prev_week_end = this_week_start - timedelta(days=1)

    prev_year, prev_month = _add_months(year, month, -1)
    prev_start, prev_end = _month_bounds(prev_year, prev_month)

    window_start = min(prev_start, prev_week_start, yesterday)
    window_end = max(month_end, this_week_end)

    qs = _filtered_income_expense_qs(
        profile_id=profile_id,
        date_start=window_start,
        date_end=window_end,
        tx_types=(TransactionType.EXPENSE,),
        date_reference=date_reference,
        include_pending=include_pending,
        exclude_ignored=True,
    )
    agg = qs.aggregate(
        today_cents=Coalesce(
            Sum('amount_cents', filter=Q(ref_date=reference_date)),
            Value(0),
        ),
        yesterday_cents=Coalesce(
            Sum('amount_cents', filter=Q(ref_date=yesterday)),
            Value(0),
        ),
        this_week_cents=Coalesce(
            Sum(
                'amount_cents',
                filter=Q(
                    ref_date__gte=this_week_start,
                    ref_date__lte=this_week_end,
                ),
            ),
            Value(0),
        ),
        previous_week_cents=Coalesce(
            Sum(
                'amount_cents',
                filter=Q(
                    ref_date__gte=prev_week_start,
                    ref_date__lte=prev_week_end,
                ),
            ),
            Value(0),
        ),
        this_month_cents=Coalesce(
            Sum(
                'amount_cents',
                filter=Q(
                    ref_date__gte=month_start,
                    ref_date__lte=month_end,
                ),
            ),
            Value(0),
        ),
        previous_month_cents=Coalesce(
            Sum(
                'amount_cents',
                filter=Q(
                    ref_date__gte=prev_start,
                    ref_date__lte=prev_end,
                ),
            ),
            Value(0),
        ),
    )

    today_cents = int(agg['today_cents'])
    yesterday_cents = int(agg['yesterday_cents'])
    this_week_cents = int(agg['this_week_cents'])
    previous_week_cents = int(agg['previous_week_cents'])
    this_month_cents = int(agg['this_month_cents'])
    previous_month_cents = int(agg['previous_month_cents'])

    elapsed_days = reference_date.day
    daily_average_cents = round(this_month_cents / elapsed_days)

    return ExpenseInsightsOut(
        reference_date=reference_date,
        is_current_month=is_current_month,
        today_cents=today_cents,
        yesterday_cents=yesterday_cents,
        today_vs_yesterday_percent=_calc_vs_previous_percent(
            today_cents,
            yesterday_cents,
        ),
        this_week_cents=this_week_cents,
        previous_week_cents=previous_week_cents,
        this_week_vs_previous_percent=_calc_vs_previous_percent(
            this_week_cents,
            previous_week_cents,
        ),
        this_month_cents=this_month_cents,
        previous_month_cents=previous_month_cents,
        this_month_vs_previous_percent=_calc_vs_previous_percent(
            this_month_cents,
            previous_month_cents,
        ),
        daily_average_cents=daily_average_cents,
    )


def _build_cash_flow_6_months(
    profile_id: int,
    year: int,
    month: int,
    date_reference: str = 'due',
    include_pending: bool = True,
) -> list[CashFlowPointOut]:
    _validate_date_reference(date_reference)
    months = [_add_months(year, month, offset) for offset in range(-5, 1)]
    month_starts = [date(y, m, 1) for y, m in months]
    range_start = month_starts[0]
    _, range_end = _month_bounds(year, month)

    if date_reference == 'transaction':
        ref_col = 'date_transaction'
    elif date_reference == 'effective':
        ref_col = 'COALESCE(date_effective, date_due)'
    else:
        ref_col = 'date_due'

    sql = f"""
        WITH scoped AS (
            SELECT
                type,
                is_effective,
                amount_cents,
                CASE
                    WHEN {ref_col} < %s THEN 0
                    WHEN {ref_col} < %s THEN 1
                    WHEN {ref_col} < %s THEN 2
                    WHEN {ref_col} < %s THEN 3
                    WHEN {ref_col} < %s THEN 4
                    ELSE 5
                END AS bucket_idx
            FROM transactions
            WHERE profile_id = %s
              AND type IN ('income', 'expense')
              AND ignore_in_totals = FALSE
              AND {ref_col} >= %s
              AND {ref_col} <= %s
        )
        SELECT
            bucket_idx,
            COALESCE(SUM(CASE
                WHEN type = 'income' AND is_effective = TRUE
                THEN amount_cents ELSE 0 END), 0),
            COALESCE(SUM(CASE
                WHEN type = 'expense' AND is_effective = TRUE
                THEN amount_cents ELSE 0 END), 0),
            COALESCE(SUM(CASE
                WHEN type = 'income'
                THEN amount_cents ELSE 0 END), 0),
            COALESCE(SUM(CASE
                WHEN type = 'expense'
                THEN amount_cents ELSE 0 END), 0)
        FROM scoped
        GROUP BY bucket_idx
    """
    params: list[int | str] = [
        month_starts[1].isoformat(),
        month_starts[2].isoformat(),
        month_starts[3].isoformat(),
        month_starts[4].isoformat(),
        month_starts[5].isoformat(),
        profile_id,
        range_start.isoformat(),
        range_end.isoformat(),
    ]
    with connection.cursor() as cursor:
        cursor.execute(sql, params)
        rows = cursor.fetchall()

    totals_by_idx: dict[int, tuple[int, int, int, int]] = {
        int(row[0]): (
            int(row[1]),
            int(row[2]),
            int(row[3]),
            int(row[4]),
        )
        for row in rows
    }

    points: list[CashFlowPointOut] = []
    for idx, (y, m) in enumerate(months):
        eff_inc, eff_exp, proj_inc, proj_exp = totals_by_idx.get(
            idx,
            (0, 0, 0, 0),
        )
        income_cents = proj_inc if include_pending else eff_inc
        expense_cents = proj_exp if include_pending else eff_exp
        net_cents = income_cents - expense_cents
        points.append(
            CashFlowPointOut(
                month=f'{y:04d}-{m:02d}',
                label=MONTH_LABELS_PT_BR[m],
                income_cents=income_cents,
                expense_cents=expense_cents,
                balance_cents=net_cents,
                net_cents=net_cents,
                effective_income_cents=eff_inc,
                effective_expense_cents=eff_exp,
                effective_net_cents=eff_inc - eff_exp,
                projected_income_cents=proj_inc,
                projected_expense_cents=proj_exp,
                projected_net_cents=proj_inc - proj_exp,
            )
        )
    return points


def _evaluate_all_budgets(
    profile_id: int,
    year: int,
    month: int,
    include_pending: bool = True,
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
            budget_type=None,
            include_pending=include_pending,
        )
    except OperationalError:
        return [], _compute_today_marker_percent(year, month)

    return list(result.items), result.today_marker_percent


def _compute_budgets_forecast_impact(
    all_budgets: list[BudgetEvaluatedOut],
    balance_config: BalanceConfigOut,
) -> tuple[int, int, int]:
    income_cents = 0
    expense_cents = 0
    mode = balance_config.budget_forecast_mode

    for item in all_budgets:
        if not item.include_in_forecast or item.ignore_in_breakdown:
            continue
        if mode == 'total_marked':
            contribution = max(0, item.limit_cents)
        else:
            contribution = max(0, item.limit_cents - item.spent_total_cents)

        if item.budget_type == 'income':
            if balance_config.include_income_budgets_in_forecast:
                income_cents += contribution
        elif item.budget_type == 'expense':
            if balance_config.include_expense_budgets_in_forecast:
                expense_cents += contribution

    return income_cents, expense_cents, income_cents - expense_cents


def _fetch_open_invoices_totals(
    profile_id: int,
    month_start: date,
    month_end: date,
    accumulate_future_balance: bool = True,
) -> tuple[int, int]:
    if not django_apps.is_installed('apps.cards'):
        return 0, 0

    lower_clause = '' if accumulate_future_balance else 'AND ci.due_date >= %s'
    sql = f"""
        WITH invoice_remaining AS (
            SELECT
                a.include_in_balance AS include_in_balance,
                CASE
                    WHEN (
                        COALESCE(inv_items.net_items_cents, 0)
                        - ci.carryover_credit_cents
                        - COALESCE(inv_pay.paid_cents, 0)
                    ) > 0
                    THEN (
                        COALESCE(inv_items.net_items_cents, 0)
                        - ci.carryover_credit_cents
                        - COALESCE(inv_pay.paid_cents, 0)
                    )
                    ELSE 0
                END AS remaining_cents
            FROM card_invoices ci
            INNER JOIN credit_cards cc ON cc.id = ci.credit_card_id
            INNER JOIN accounts a ON a.id = cc.default_payment_account_id
            LEFT JOIN (
                SELECT
                    invoice_id,
                    SUM(
                        CASE
                            WHEN type = 'expense' THEN amount_cents
                            WHEN type = 'income' THEN -amount_cents
                            ELSE 0
                        END
                    ) AS net_items_cents
                FROM transactions
                WHERE credit_card_id IS NOT NULL
                GROUP BY invoice_id
            ) inv_items ON inv_items.invoice_id = ci.id
            LEFT JOIN (
                SELECT invoice_id, SUM(amount_cents) AS paid_cents
                FROM invoice_payments
                GROUP BY invoice_id
            ) inv_pay ON inv_pay.invoice_id = ci.id
            WHERE cc.profile_id = %s
              AND a.profile_id = %s
              AND a.is_archived = FALSE
              AND ci.status != 'paid'
              AND ci.due_date <= %s
              {lower_clause}
        )
        SELECT
            COALESCE(SUM(
                CASE
                    WHEN include_in_balance = TRUE THEN remaining_cents
                    ELSE 0
                END
            ), 0) AS included_open_invoices_cents,
            COALESCE(SUM(
                CASE
                    WHEN include_in_balance = FALSE THEN remaining_cents
                    ELSE 0
                END
            ), 0) AS excluded_open_invoices_cents
        FROM invoice_remaining
    """
    params: list[int | str] = [
        profile_id,
        profile_id,
        month_end.isoformat(),
    ]
    if not accumulate_future_balance:
        params.append(month_start.isoformat())

    try:
        with connection.cursor() as cursor:
            cursor.execute(sql, params)
            row = cursor.fetchone()
    except OperationalError:
        return 0, 0

    if row is None:
        return 0, 0
    return int(row[0]), int(row[1])


def _fetch_breakdown_movements(
    profile_id: int,
    month_start: date,
    month_end: date,
    date_reference: str = 'due',
    accumulate_future_balance: bool = True,
) -> dict[str, int]:
    pending_date_expr = (
        't.date_transaction'
        if date_reference == 'transaction'
        else 't.date_due'
    )
    pending_window_expr = (
        'm.pending_date <= %s'
        if accumulate_future_balance
        else 'm.pending_date BETWEEN %s AND %s'
    )

    sql = f"""
        WITH account_movements AS (
            SELECT
                t.account_id AS account_id,
                t.type AS tx_type,
                t.is_effective AS is_effective,
                t.ignore_in_totals AS ignore_in_totals,
                COALESCE(t.date_effective, t.date_due) AS eff_date,
                {pending_date_expr} AS pending_date,
                CASE
                    WHEN t.type = 'income' THEN t.amount_cents
                    WHEN t.type IN ('expense', 'transfer', 'invoice_payment')
                        THEN -t.amount_cents
                    ELSE 0
                END AS signed_cents,
                t.amount_cents AS amount_cents,
                'origin' AS side
            FROM transactions t
            WHERE t.profile_id = %s
              AND t.credit_card_id IS NULL
              AND t.account_id IS NOT NULL

            UNION ALL

            SELECT
                t.destination_account_id AS account_id,
                t.type AS tx_type,
                t.is_effective AS is_effective,
                t.ignore_in_totals AS ignore_in_totals,
                COALESCE(t.date_effective, t.date_due) AS eff_date,
                {pending_date_expr} AS pending_date,
                t.amount_cents AS signed_cents,
                t.amount_cents AS amount_cents,
                'destination' AS side
            FROM transactions t
            WHERE t.profile_id = %s
              AND t.type = 'transfer'
              AND t.destination_account_id IS NOT NULL
        ),
        classified AS (
            SELECT
                a.include_in_balance AS include_in_balance,
                m.tx_type AS tx_type,
                m.side AS side,
                m.is_effective AS is_effective,
                m.ignore_in_totals AS ignore_in_totals,
                m.signed_cents AS signed_cents,
                m.amount_cents AS amount_cents,
                CASE WHEN m.eff_date < %s THEN 1 ELSE 0 END AS is_before_month,
                CASE
                    WHEN m.eff_date BETWEEN %s AND %s THEN 1
                    ELSE 0
                END AS is_in_eff_month,
                CASE
                    WHEN m.eff_date <= %s THEN 1
                    ELSE 0
                END AS is_upto_eff_end,
                CASE
                    WHEN {pending_window_expr} THEN 1
                    ELSE 0
                END AS is_in_pending_window
            FROM account_movements m
            INNER JOIN accounts a ON a.id = m.account_id
            WHERE a.profile_id = %s
              AND a.is_archived = FALSE
        )
        SELECT
            COALESCE(SUM(CASE
                WHEN include_in_balance = TRUE
                 AND is_effective = TRUE
                 AND is_before_month = 1
                THEN signed_cents ELSE 0 END), 0),
            COALESCE(SUM(CASE
                WHEN include_in_balance = TRUE
                 AND is_effective = TRUE
                 AND is_in_eff_month = 1
                 AND tx_type = 'income' AND side = 'origin'
                 AND ignore_in_totals = FALSE
                THEN amount_cents ELSE 0 END), 0),
            COALESCE(SUM(CASE
                WHEN include_in_balance = TRUE
                 AND is_effective = TRUE
                 AND is_in_eff_month = 1
                 AND tx_type = 'income' AND side = 'origin'
                 AND ignore_in_totals = TRUE
                THEN amount_cents ELSE 0 END), 0),
            COALESCE(SUM(CASE
                WHEN include_in_balance = TRUE
                 AND is_effective = TRUE
                 AND is_in_eff_month = 1
                 AND tx_type = 'transfer' AND side = 'destination'
                THEN amount_cents ELSE 0 END), 0),
            COALESCE(SUM(CASE
                WHEN include_in_balance = TRUE
                 AND is_effective = TRUE
                 AND is_in_eff_month = 1
                 AND tx_type = 'transfer' AND side = 'origin'
                THEN amount_cents ELSE 0 END), 0),
            COALESCE(SUM(CASE
                WHEN include_in_balance = TRUE
                 AND is_effective = TRUE
                 AND is_in_eff_month = 1
                 AND tx_type = 'expense' AND side = 'origin'
                 AND ignore_in_totals = FALSE
                THEN amount_cents ELSE 0 END), 0),
            COALESCE(SUM(CASE
                WHEN include_in_balance = TRUE
                 AND is_effective = TRUE
                 AND is_in_eff_month = 1
                 AND tx_type = 'expense' AND side = 'origin'
                 AND ignore_in_totals = TRUE
                THEN amount_cents ELSE 0 END), 0),
            COALESCE(SUM(CASE
                WHEN include_in_balance = TRUE
                 AND is_effective = TRUE
                 AND is_in_eff_month = 1
                 AND tx_type = 'invoice_payment' AND side = 'origin'
                THEN amount_cents ELSE 0 END), 0),
            COALESCE(SUM(CASE
                WHEN include_in_balance = TRUE
                 AND is_effective = FALSE
                 AND is_in_pending_window = 1
                 AND tx_type = 'income' AND side = 'origin'
                 AND ignore_in_totals = FALSE
                THEN amount_cents ELSE 0 END), 0),
            COALESCE(SUM(CASE
                WHEN include_in_balance = TRUE
                 AND is_effective = FALSE
                 AND is_in_pending_window = 1
                 AND tx_type = 'income' AND side = 'origin'
                 AND ignore_in_totals = TRUE
                THEN amount_cents ELSE 0 END), 0),
            COALESCE(SUM(CASE
                WHEN include_in_balance = TRUE
                 AND is_effective = FALSE
                 AND is_in_pending_window = 1
                 AND tx_type = 'transfer' AND side = 'destination'
                THEN amount_cents ELSE 0 END), 0),
            COALESCE(SUM(CASE
                WHEN include_in_balance = TRUE
                 AND is_effective = FALSE
                 AND is_in_pending_window = 1
                 AND tx_type = 'transfer' AND side = 'origin'
                THEN amount_cents ELSE 0 END), 0),
            COALESCE(SUM(CASE
                WHEN include_in_balance = TRUE
                 AND is_effective = FALSE
                 AND is_in_pending_window = 1
                 AND tx_type = 'expense' AND side = 'origin'
                 AND ignore_in_totals = FALSE
                THEN amount_cents ELSE 0 END), 0),
            COALESCE(SUM(CASE
                WHEN include_in_balance = TRUE
                 AND is_effective = FALSE
                 AND is_in_pending_window = 1
                 AND tx_type = 'expense' AND side = 'origin'
                 AND ignore_in_totals = TRUE
                THEN amount_cents ELSE 0 END), 0),
            COALESCE(SUM(CASE
                WHEN include_in_balance = FALSE
                 AND is_effective = TRUE
                 AND is_upto_eff_end = 1
                THEN signed_cents ELSE 0 END), 0),
            COALESCE(SUM(CASE
                WHEN include_in_balance = FALSE
                 AND is_effective = FALSE
                 AND is_in_pending_window = 1
                THEN signed_cents ELSE 0 END), 0)
        FROM classified
    """

    month_start_iso = month_start.isoformat()
    month_end_iso = month_end.isoformat()
    params: list[int | str] = [
        profile_id,
        profile_id,
        month_start_iso,
        month_start_iso,
        month_end_iso,
        month_end_iso,
    ]
    if accumulate_future_balance:
        params.append(month_end_iso)
    else:
        params.extend([month_start_iso, month_end_iso])
    params.append(profile_id)

    with connection.cursor() as cursor:
        cursor.execute(sql, params)
        row = cursor.fetchone()

    keys = (
        'included_opening_mov_cents',
        'effective_income_cents',
        'ignored_income_cents',
        'effective_transfers_in_cents',
        'effective_transfers_out_cents',
        'effective_expense_cents',
        'ignored_expense_cents',
        'paid_invoices_cents',
        'pending_income_cents',
        'pending_ignored_income_cents',
        'pending_transfers_in_cents',
        'pending_transfers_out_cents',
        'pending_expense_cents',
        'pending_ignored_expense_cents',
        'excluded_effective_mov_cents',
        'excluded_pending_mov_cents',
    )
    if row is None:
        return {key: 0 for key in keys}
    return {key: int(row[idx]) for idx, key in enumerate(keys)}


def _build_balance_sparkline(
    profile_id: int,
    year: int,
    month: int,
    balance_config: BalanceConfigOut,
    include_pending: bool = True,
    included_initial_cents: int | None = None,
) -> list[SparklinePointOut]:
    if not balance_config.sparkline_enabled:
        return []

    today = timezone.localdate()
    month_start, month_end = _month_bounds(year, month)
    anchor_date = (
        today if (year == today.year and month == today.month) else month_end
    )

    if balance_config.sparkline_period == 'current_week':
        start_date = anchor_date - timedelta(days=anchor_date.weekday())
    else:
        start_date = anchor_date - timedelta(days=6)

    sparkline_dates = [
        start_date + timedelta(days=offset) for offset in range(7)
    ]
    spark_start = sparkline_dates[0]
    spark_end = sparkline_dates[-1]

    if spark_end > month_end:
        tx_services.ensure_materialized(
            profile_id=profile_id,
            up_to_date=spark_end,
        )

    if balance_config.include_opening_balance:
        if included_initial_cents is None:
            init_agg = Account.objects.filter(
                profile_id=profile_id,
                is_archived=False,
                include_in_balance=True,
            ).aggregate(total=Coalesce(Sum('initial_balance_cents'), Value(0)))
            initial_balance_cents = int(init_agg['total'])
        else:
            initial_balance_cents = included_initial_cents
    else:
        initial_balance_cents = 0

    ref_col = (
        't.date_transaction'
        if balance_config.sparkline_date_reference == 'transaction'
        else 't.date_due'
    )
    extra_clauses = [f'AND {ref_col} <= %s']
    branch_params: list[int | str] = [spark_end.isoformat()]
    if not include_pending:
        extra_clauses.append('AND t.is_effective = TRUE')
    if balance_config.sparkline_only_variable:
        extra_clauses.append("AND t.recurrence_type = 'variable'")
    if not balance_config.include_opening_balance:
        extra_clauses.append(f'AND {ref_col} >= %s')
        branch_params.append(month_start.isoformat())

    extra_sql = '\n              '.join(extra_clauses)
    sql = f"""
        WITH account_movements AS (
            SELECT
                t.account_id AS account_id,
                {ref_col} AS ref_date,
                CASE
                    WHEN t.type = 'income' THEN t.amount_cents
                    WHEN t.type IN ('expense', 'transfer', 'invoice_payment')
                        THEN -t.amount_cents
                    ELSE 0
                END AS signed_cents
            FROM transactions t
            WHERE t.profile_id = %s
              AND t.credit_card_id IS NULL
              AND t.account_id IS NOT NULL
              {extra_sql}

            UNION ALL

            SELECT
                t.destination_account_id AS account_id,
                {ref_col} AS ref_date,
                t.amount_cents AS signed_cents
            FROM transactions t
            WHERE t.profile_id = %s
              AND t.type = 'transfer'
              AND t.destination_account_id IS NOT NULL
              {extra_sql}
        ),
        bucketed AS (
            SELECT
                CASE
                    WHEN m.ref_date < %s THEN NULL
                    ELSE m.ref_date
                END AS bucket_date,
                m.signed_cents AS signed_cents
            FROM account_movements m
            INNER JOIN accounts a ON a.id = m.account_id
            WHERE a.profile_id = %s
              AND a.is_archived = FALSE
              AND a.include_in_balance = TRUE
        )
        SELECT
            bucket_date,
            COALESCE(SUM(signed_cents), 0) AS net_cents
        FROM bucketed
        GROUP BY bucket_date
    """
    params: list[int | str] = [
        profile_id,
        *branch_params,
        profile_id,
        *branch_params,
        spark_start.isoformat(),
        profile_id,
    ]
    with connection.cursor() as cursor:
        cursor.execute(sql, params)
        rows = cursor.fetchall()

    before_net_cents = 0
    deltas_by_day: dict[date, int] = {}
    for bucket_date, net_cents in rows:
        if bucket_date is None:
            before_net_cents += int(net_cents)
        else:
            deltas_by_day[_coerce_date(bucket_date)] = int(net_cents)

    running_balance = initial_balance_cents + before_net_cents
    points: list[SparklinePointOut] = []
    for day in sparkline_dates:
        delta = deltas_by_day.get(day, 0)
        running_balance += delta
        points.append(
            SparklinePointOut(
                date=day,
                label_month_day=f'{day.day:02d}/{day.month:02d}',
                label_weekday=WEEKDAY_LABELS_PT_BR[day.weekday()],
                balance_cents=running_balance,
                delta_cents=delta,
            )
        )
    return points


def get_balance_breakdown(
    profile_id: int,
    year: int | None = None,
    month: int | None = None,
    date_reference: str = 'due',
    include_pending: bool = True,
) -> BalanceBreakdownOut:
    resolved_year, resolved_month = _resolve_period(year, month)
    _validate_date_reference(date_reference)
    month_start, month_end = _month_bounds(resolved_year, resolved_month)
    tx_services.ensure_materialized(
        profile_id=profile_id,
        up_to_date=month_end,
    )

    prefs = profile_services.get_profile_preferences(profile_id)
    balance_config = prefs.balance_config

    init_rows = (
        Account.objects.filter(profile_id=profile_id, is_archived=False)
        .values('include_in_balance')
        .annotate(
            total_initial=Coalesce(Sum('initial_balance_cents'), Value(0))
        )
    )
    included_initial_cents = 0
    excluded_initial_cents = 0
    for row in init_rows:
        if row['include_in_balance']:
            included_initial_cents = int(row['total_initial'])
        else:
            excluded_initial_cents = int(row['total_initial'])

    mov = _fetch_breakdown_movements(
        profile_id=profile_id,
        month_start=month_start,
        month_end=month_end,
        date_reference=date_reference,
        accumulate_future_balance=balance_config.accumulate_future_balance,
    )

    opening_cents = included_initial_cents + mov['included_opening_mov_cents']
    effective_opening = (
        opening_cents if balance_config.include_opening_balance else 0
    )

    effective_income_cents = mov['effective_income_cents']
    ignored_income_cents = mov['ignored_income_cents']
    effective_transfers_in_cents = mov['effective_transfers_in_cents']
    effective_transfers_out_cents = mov['effective_transfers_out_cents']
    effective_expense_cents = mov['effective_expense_cents']
    ignored_expense_cents = mov['ignored_expense_cents']
    paid_invoices_cents = mov['paid_invoices_cents']

    current_balance_cents = (
        effective_opening
        + effective_income_cents
        + ignored_income_cents
        + effective_transfers_in_cents
        - effective_transfers_out_cents
        - effective_expense_cents
        - ignored_expense_cents
        - paid_invoices_cents
    )

    excluded_accounts_balance_cents = (
        excluded_initial_cents + mov['excluded_effective_mov_cents']
    )

    if include_pending:
        pending_income_cents = mov['pending_income_cents']
        pending_ignored_income_cents = mov['pending_ignored_income_cents']
        pending_transfers_in_cents = mov['pending_transfers_in_cents']
        pending_transfers_out_cents = mov['pending_transfers_out_cents']
        pending_expense_cents = mov['pending_expense_cents']
        pending_ignored_expense_cents = mov['pending_ignored_expense_cents']

        (
            open_invoices_cents,
            excluded_open_invoices_cents,
        ) = _fetch_open_invoices_totals(
            profile_id=profile_id,
            month_start=month_start,
            month_end=month_end,
            accumulate_future_balance=balance_config.accumulate_future_balance,
        )

        all_budgets, _ = _evaluate_all_budgets(
            profile_id=profile_id,
            year=resolved_year,
            month=resolved_month,
            include_pending=include_pending,
        )
        (
            forecast_budgets_income_cents,
            forecast_budgets_expense_cents,
            forecast_budgets_impact_cents,
        ) = _compute_budgets_forecast_impact(all_budgets, balance_config)

        projected_balance_cents = (
            current_balance_cents
            + pending_income_cents
            + pending_ignored_income_cents
            + pending_transfers_in_cents
            - pending_transfers_out_cents
            - pending_expense_cents
            - pending_ignored_expense_cents
            - open_invoices_cents
            + forecast_budgets_impact_cents
        )
        excluded_accounts_projected_cents = (
            excluded_accounts_balance_cents
            + mov['excluded_pending_mov_cents']
            - excluded_open_invoices_cents
        )
    else:
        pending_income_cents = 0
        pending_ignored_income_cents = 0
        pending_transfers_in_cents = 0
        pending_transfers_out_cents = 0
        pending_expense_cents = 0
        pending_ignored_expense_cents = 0
        open_invoices_cents = 0
        forecast_budgets_income_cents = 0
        forecast_budgets_expense_cents = 0
        forecast_budgets_impact_cents = 0
        projected_balance_cents = current_balance_cents
        excluded_accounts_projected_cents = excluded_accounts_balance_cents

    return BalanceBreakdownOut(
        year=resolved_year,
        month=resolved_month,
        date_reference=date_reference,
        include_pending=include_pending,
        include_opening_balance=balance_config.include_opening_balance,
        accumulate_future_balance=balance_config.accumulate_future_balance,
        budget_forecast_mode=balance_config.budget_forecast_mode,
        opening_cents=opening_cents,
        effective_income_cents=effective_income_cents,
        ignored_income_cents=ignored_income_cents,
        effective_transfers_in_cents=effective_transfers_in_cents,
        effective_transfers_out_cents=effective_transfers_out_cents,
        effective_expense_cents=effective_expense_cents,
        ignored_expense_cents=ignored_expense_cents,
        paid_invoices_cents=paid_invoices_cents,
        current_balance_cents=current_balance_cents,
        pending_income_cents=pending_income_cents,
        pending_ignored_income_cents=pending_ignored_income_cents,
        pending_transfers_in_cents=pending_transfers_in_cents,
        pending_transfers_out_cents=pending_transfers_out_cents,
        pending_expense_cents=pending_expense_cents,
        pending_ignored_expense_cents=pending_ignored_expense_cents,
        open_invoices_cents=open_invoices_cents,
        forecast_budgets_income_cents=forecast_budgets_income_cents,
        forecast_budgets_expense_cents=forecast_budgets_expense_cents,
        forecast_budgets_impact_cents=forecast_budgets_impact_cents,
        projected_balance_cents=projected_balance_cents,
        excluded_accounts_balance_cents=excluded_accounts_balance_cents,
        excluded_accounts_projected_cents=excluded_accounts_projected_cents,
    )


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


def _build_goals_dashboard_summary(
    profile_id: int,
) -> GoalsDashboardSummaryOut:
    empty = GoalsDashboardSummaryOut(
        active_count=0,
        completed_count=0,
        total_target_cents=0,
        total_current_cents=0,
        overall_progress_percent=0.0,
        top_goals=[],
    )
    if not django_apps.is_installed('apps.goals'):
        return empty

    try:
        from apps.goals.models import Goal, GoalStatus
        from apps.goals.services import (
            compute_goal_metrics,
            compute_overall_progress_percent,
        )
    except ImportError:
        return empty

    try:
        rows = list(
            Goal.objects.filter(
                profile_id=profile_id,
                status__in=[GoalStatus.ACTIVE, GoalStatus.COMPLETED],
            )
            .values(
                'id',
                'name',
                'icon',
                'color',
                'target_cents',
                'initial_cents',
                'target_date',
                'status',
            )
            .annotate(
                contributions_total_cents=Coalesce(
                    Sum('contributions__amount_cents'),
                    Value(0),
                    output_field=BigIntegerField(),
                )
            )
        )
    except OperationalError:
        return empty

    if not rows:
        return empty

    today = timezone.localdate()
    active_count = 0
    completed_count = 0
    total_target_cents = 0
    total_current_cents = 0
    active_minis: list[GoalDashboardMiniOut] = []

    for row in rows:
        status = row['status']
        if status == GoalStatus.COMPLETED:
            completed_count += 1
            continue
        if status != GoalStatus.ACTIVE:
            continue

        active_count += 1
        target_cents = int(row['target_cents'])
        initial_cents = int(row['initial_cents'])
        contrib_total = int(row['contributions_total_cents'] or 0)
        (
            current_cents,
            remaining_cents,
            progress_percent,
            days_remaining,
            ideal_monthly_cents,
        ) = compute_goal_metrics(
            target_cents=target_cents,
            initial_cents=initial_cents,
            contributions_total_cents=contrib_total,
            target_date=row['target_date'],
            today=today,
        )
        total_target_cents += target_cents
        total_current_cents += current_cents
        active_minis.append(
            GoalDashboardMiniOut(
                id=int(row['id']),
                name=str(row['name']),
                icon=str(row['icon']),
                color=str(row['color']),
                target_cents=target_cents,
                current_cents=current_cents,
                remaining_cents=remaining_cents,
                progress_percent=progress_percent,
                target_date=row['target_date'],
                days_remaining=days_remaining,
                ideal_monthly_cents=ideal_monthly_cents,
            )
        )

    active_minis.sort(
        key=lambda g: (
            g.target_date is None,
            g.target_date or date.max,
            -g.progress_percent,
            g.id,
        )
    )

    return GoalsDashboardSummaryOut(
        active_count=active_count,
        completed_count=completed_count,
        total_target_cents=total_target_cents,
        total_current_cents=total_current_cents,
        overall_progress_percent=compute_overall_progress_percent(
            total_current_cents=total_current_cents,
            total_target_cents=total_target_cents,
        ),
        top_goals=active_minis[:5],
    )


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
        cards_prev = cards_services.list_cards(
            profile_id=profile_id,
            year=prev_year,
            month=prev_month,
            include_archived=False,
        )
        prev_invoices_total = cards_prev.totals.total_invoices_cents
    else:
        prev_invoices_total = 0

    (
        curr_received,
        curr_spent,
        curr_income_count,
        curr_expense_count,
    ) = _aggregate_income_expense_summary(
        profile_id=profile_id,
        date_start=month_start,
        date_end=month_end,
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
    prev_received = cash_flow[-2].income_cents
    prev_spent = cash_flow[-2].expense_cents

    prefs = profile_services.get_profile_preferences(profile_id)
    balance_config = prefs.balance_config

    opening_cents = sum(
        acc.opening_balance_cents
        for acc in accounts_curr.items
        if acc.include_in_balance
    )
    prev_accounts_balance = opening_cents if prev_year >= 2000 else 0
    included_initial_cents = sum(
        acc.initial_balance_cents
        for acc in accounts_curr.items
        if acc.include_in_balance
    )
    raw_current_cents = accounts_curr.totals.current_balance_cents
    opening_offset = (
        0 if balance_config.include_opening_balance else opening_cents
    )
    current_cents = raw_current_cents - opening_offset

    all_budgets_items, today_marker_percent = _evaluate_all_budgets(
        profile_id=profile_id,
        year=resolved_year,
        month=resolved_month,
        include_pending=include_pending,
    )
    budgets_items = [
        item
        for item in all_budgets_items
        if item.budget_type == 'expense' and item.show_on_dashboard
    ]
    _, _, forecast_budgets_impact_cents = _compute_budgets_forecast_impact(
        all_budgets_items,
        balance_config,
    )

    if balance_config.accumulate_future_balance:
        projected_cents = (
            accounts_curr.totals.projected_balance_cents
            - opening_offset
            + forecast_budgets_impact_cents
        )
    else:
        mov = _fetch_breakdown_movements(
            profile_id=profile_id,
            month_start=month_start,
            month_end=month_end,
            date_reference='due',
            accumulate_future_balance=False,
        )
        open_invoices_cents, _ = _fetch_open_invoices_totals(
            profile_id=profile_id,
            month_start=month_start,
            month_end=month_end,
            accumulate_future_balance=False,
        )
        projected_cents = (
            current_cents
            + mov['pending_income_cents']
            + mov['pending_ignored_income_cents']
            + mov['pending_transfers_in_cents']
            - mov['pending_transfers_out_cents']
            - mov['pending_expense_cents']
            - mov['pending_ignored_expense_cents']
            - open_invoices_cents
            + forecast_budgets_impact_cents
        )

    balance_timeline = BalanceTimelineOut(
        opening_cents=opening_cents,
        current_cents=current_cents,
        projected_cents=projected_cents,
    )

    balance_sparkline = _build_balance_sparkline(
        profile_id=profile_id,
        year=resolved_year,
        month=resolved_month,
        balance_config=balance_config,
        include_pending=include_pending,
        included_initial_cents=included_initial_cents,
    )

    curr_invoices_total = cards_curr.totals.total_invoices_cents
    kpis = DashboardKpisOut(
        accounts_balance=KpiMetricOut(
            amount_cents=raw_current_cents,
            vs_previous_month_percent=_calc_vs_previous_percent(
                raw_current_cents,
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

    savings_summary = _build_savings_summary(
        income_cents=curr_received,
        expense_cents=curr_spent,
        income_count=curr_income_count,
        expense_count=curr_expense_count,
    )
    cards_totals = _build_cards_totals(cards_curr)
    expense_insights = _build_expense_insights(
        profile_id=profile_id,
        year=resolved_year,
        month=resolved_month,
        date_reference=date_reference,
        include_pending=include_pending,
    )
    goals_summary = _build_goals_dashboard_summary(profile_id=profile_id)

    return DashboardOut(
        year=resolved_year,
        month=resolved_month,
        balance_timeline=balance_timeline,
        balance_sparkline=balance_sparkline,
        hero_income_cents=curr_received,
        hero_expense_cents=curr_spent,
        balance_config=balance_config,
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
        savings_summary=savings_summary,
        cards_totals=cards_totals,
        expense_insights=expense_insights,
        goals_summary=goals_summary,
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


_CSV_FORMULA_CHARS = ('=', '+', '-', '@')
_CSV_EXPORT_HEADERS = (
    'Data Lançamento',
    'Data Vencimento',
    'Data Efetivação',
    'Tipo',
    'Descrição',
    'Categoria',
    'Subcategoria',
    'Conta/Cartão',
    'Tags',
    'Situação',
    'Valor (R$)',
    'Notas',
)


def _compute_previous_period(
    date_start: date,
    date_end: date,
) -> tuple[date, date]:
    last_day_of_end_month = calendar.monthrange(
        date_end.year,
        date_end.month,
    )[1]
    if date_start.day == 1 and date_end.day == last_day_of_end_month:
        months_span = (
            (date_end.year - date_start.year) * 12
            + (date_end.month - date_start.month)
            + 1
        )
        prev_start_y, prev_start_m = _add_months(
            date_start.year,
            date_start.month,
            -months_span,
        )
        prev_end_y, prev_end_m = _add_months(
            date_start.year,
            date_start.month,
            -1,
        )
        prev_start = date(prev_start_y, prev_start_m, 1)
        prev_end_last_day = calendar.monthrange(prev_end_y, prev_end_m)[1]
        prev_end = date(prev_end_y, prev_end_m, prev_end_last_day)
        return prev_start, prev_end

    span_days = (date_end - date_start).days + 1
    prev_end = date_start - timedelta(days=1)
    prev_start = prev_end - timedelta(days=span_days - 1)
    return prev_start, prev_end


def _calc_comparison_delta_percent(
    delta_cents: int,
    previous_cents: int,
) -> float | None:
    if previous_cents == 0:
        return None
    return round((delta_cents / abs(previous_cents)) * 100, 2)


def _sanitize_csv_text(value: str | None) -> str:
    if not value:
        return ''
    text = str(value)
    stripped = text.lstrip(' \t\r\n')
    if text.startswith(('\t', '\r')) or (
        stripped and stripped[0] in _CSV_FORMULA_CHARS
    ):
        return f"'{text}"
    return text


def _format_cents_brl(amount_cents: int, *, negative: bool = False) -> str:
    sign = '-' if negative and amount_cents > 0 else ''
    abs_cents = abs(amount_cents)
    reais = abs_cents // 100
    centavos = abs_cents % 100
    return f'{sign}{reais},{centavos:02d}'


def _compute_report_total(
    report_type: str,
    income_cents: int,
    expense_cents: int,
) -> int:
    if report_type == 'expense':
        return expense_cents
    if report_type == 'income':
        return income_cents
    return income_cents - expense_cents


def _fetch_report_transactions(
    profile_id: int,
    payload: ReportFilterIn,
    date_start: date,
    date_end: date,
    *,
    expanded_category_ids: set[int] | None = None,
) -> list[Transaction]:
    if payload.report_type == 'expense':
        allowed_types: tuple[str, ...] = (TransactionType.EXPENSE,)
    elif payload.report_type == 'income':
        allowed_types = (TransactionType.INCOME,)
    else:
        allowed_types = (TransactionType.INCOME, TransactionType.EXPENSE)

    qs = tx_services._base_tx_queryset(profile_id).filter(
        type__in=allowed_types,
        ignore_in_totals=False,
    )
    qs = _annotate_ref_date(qs, payload.date_reference).filter(
        ref_date__gte=date_start,
        ref_date__lte=date_end,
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

    if expanded_category_ids is not None:
        qs = qs.filter(category_id__in=expanded_category_ids)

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
    return list(qs.order_by(*order_fields))


def _resolve_expanded_category_ids(
    profile_id: int,
    category_ids: list[int],
) -> set[int] | None:
    if not category_ids:
        return None
    expanded_ids = set(category_ids)
    child_ids = Category.objects.filter(
        profile_id=profile_id,
        parent_id__in=expanded_ids,
    ).values_list('id', flat=True)
    expanded_ids.update(child_ids)
    return expanded_ids


def _merge_groups_with_previous(
    current_groups: list[ReportGroupItemOut],
    previous_groups: list[ReportGroupItemOut],
) -> list[ReportGroupItemOut]:
    prev_by_key = {item.key: item for item in previous_groups}
    seen_keys: set[str] = set()
    merged: list[ReportGroupItemOut] = []

    for curr in current_groups:
        seen_keys.add(curr.key)
        prev = prev_by_key.get(curr.key)
        prev_total = prev.total_cents if prev is not None else 0
        delta_cents = curr.total_cents - prev_total
        merged.append(
            curr.model_copy(
                update={
                    'previous_total_cents': prev_total,
                    'delta_cents': delta_cents,
                    'delta_percent': _calc_comparison_delta_percent(
                        delta_cents,
                        prev_total,
                    ),
                }
            )
        )

    for prev in previous_groups:
        if prev.key in seen_keys:
            continue
        delta_cents = -prev.total_cents
        merged.append(
            ReportGroupItemOut(
                key=prev.key,
                label=prev.label,
                icon=prev.icon,
                color=prev.color,
                total_cents=0,
                percent=0.0,
                transaction_count=0,
                previous_total_cents=prev.total_cents,
                delta_cents=delta_cents,
                delta_percent=_calc_comparison_delta_percent(
                    delta_cents,
                    prev.total_cents,
                ),
            )
        )

    merged.sort(
        key=lambda item: (
            -item.total_cents,
            -(item.previous_total_cents or 0),
            item.label.lower(),
        )
    )
    return merged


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

    expanded_category_ids = _resolve_expanded_category_ids(
        profile_id,
        payload.category_ids,
    )
    tx_list = _fetch_report_transactions(
        profile_id=profile_id,
        payload=payload,
        date_start=payload.date_start,
        date_end=payload.date_end,
        expanded_category_ids=expanded_category_ids,
    )

    total_income_cents = sum(
        tx.amount_cents for tx in tx_list if tx.type == TransactionType.INCOME
    )
    total_expense_cents = sum(
        tx.amount_cents for tx in tx_list if tx.type == TransactionType.EXPENSE
    )
    total_cents = _compute_report_total(
        payload.report_type,
        total_income_cents,
        total_expense_cents,
    )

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

    comparison: ReportComparisonOut | None = None
    if payload.compare_previous_period:
        prev_start, prev_end = _compute_previous_period(
            payload.date_start,
            payload.date_end,
        )
        prev_tx_list = _fetch_report_transactions(
            profile_id=profile_id,
            payload=payload,
            date_start=prev_start,
            date_end=prev_end,
            expanded_category_ids=expanded_category_ids,
        )
        prev_income_cents = sum(
            tx.amount_cents
            for tx in prev_tx_list
            if tx.type == TransactionType.INCOME
        )
        prev_expense_cents = sum(
            tx.amount_cents
            for tx in prev_tx_list
            if tx.type == TransactionType.EXPENSE
        )
        prev_total_cents = _compute_report_total(
            payload.report_type,
            prev_income_cents,
            prev_expense_cents,
        )
        comp_delta_cents = total_cents - prev_total_cents
        comparison = ReportComparisonOut(
            previous_date_start=prev_start,
            previous_date_end=prev_end,
            previous_total_cents=prev_total_cents,
            delta_cents=comp_delta_cents,
            delta_percent=_calc_comparison_delta_percent(
                comp_delta_cents,
                prev_total_cents,
            ),
        )
        if payload.group_by != 'none':
            prev_groups = _group_transactions(prev_tx_list, payload.group_by)
            groups = _merge_groups_with_previous(groups, prev_groups)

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
        comparison=comparison,
    )


def export_report_csv(
    profile_id: int,
    payload: ReportFilterIn,
) -> HttpResponse:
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
    expanded_category_ids = _resolve_expanded_category_ids(
        profile_id,
        payload.category_ids,
    )
    tx_list = _fetch_report_transactions(
        profile_id=profile_id,
        payload=payload,
        date_start=payload.date_start,
        date_end=payload.date_end,
        expanded_category_ids=expanded_category_ids,
    )

    buffer = io.StringIO()
    buffer.write('\ufeff')
    writer = csv.writer(buffer, delimiter=';', lineterminator='\r\n')
    writer.writerow(_CSV_EXPORT_HEADERS)

    for tx in tx_list:
        cat = tx.category
        if cat is not None and cat.parent is not None:
            cat_name = cat.parent.name
            subcat_name = cat.name
        elif cat is not None:
            cat_name = cat.name
            subcat_name = ''
        else:
            cat_name = ''
            subcat_name = ''

        if tx.credit_card is not None:
            account_or_card = tx.credit_card.name
        elif tx.account is not None:
            account_or_card = tx.account.name
        else:
            account_or_card = ''

        tags_str = ', '.join(tag.name for tag in tx.tags.all())
        status_label = 'Efetivado' if tx.is_effective else 'Pendente'
        amount_str = _format_cents_brl(
            tx.amount_cents,
            negative=(tx.type == TransactionType.EXPENSE),
        )

        writer.writerow(
            [
                tx.date_transaction.strftime('%d/%m/%Y'),
                tx.date_due.strftime('%d/%m/%Y'),
                (
                    tx.date_effective.strftime('%d/%m/%Y')
                    if tx.date_effective is not None
                    else ''
                ),
                tx.get_type_display(),
                _sanitize_csv_text(tx.description),
                _sanitize_csv_text(cat_name),
                _sanitize_csv_text(subcat_name),
                _sanitize_csv_text(account_or_card),
                _sanitize_csv_text(tags_str),
                status_label,
                amount_str,
                _sanitize_csv_text(tx.notes),
            ]
        )

    filename = (
        f'relatorio_{payload.date_start.isoformat()}_'
        f'{payload.date_end.isoformat()}.csv'
    )
    response = HttpResponse(
        buffer.getvalue(),
        content_type='text/csv; charset=utf-8',
    )
    response['Content-Disposition'] = f'attachment; filename="{filename}"'
    return response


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
