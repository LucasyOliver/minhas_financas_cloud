from dataclasses import dataclass
from datetime import date, timedelta

from core.exceptions import DomainError
from django.apps import apps as django_apps
from django.db import OperationalError
from django.db.models import Case, DateField, F, Q, Sum, Value, When
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.accounts.models import Account
from apps.budgets import services as budgets_services
from apps.budgets.models import (
    Budget,
    BudgetDateReference,
    BudgetPeriodType,
    BudgetScope,
    BudgetType,
)
from apps.cards import services as cards_services
from apps.cards.models import CardInvoice, InvoicePayment, InvoiceStatus
from apps.categories.models import Category
from apps.profiles import services as profile_services
from apps.profiles.schemas import BalanceConfigOut
from apps.reports.schemas import (
    BalanceProjectionMonthOut,
    BalanceProjectionOut,
)
from apps.reports.services import (
    MONTH_LABELS_PT_BR,
    _add_months,
    _month_bounds,
    _resolve_period,
    _validate_date_reference,
    _validate_period,
)
from apps.transactions import services as tx_services
from apps.transactions.models import (
    RecurrenceException,
    RecurrenceFrequency,
    RecurrenceKind,
    RecurrenceRule,
    Transaction,
    TransactionTag,
    TransactionType,
)

MIN_PROJECTION_MONTHS = 1
MAX_PROJECTION_MONTHS = 24


@dataclass(frozen=True)
class _ProjectedTxRecord:
    tx_type: str
    amount_cents: int
    date_transaction: date
    date_due: date
    date_effective: date | None
    category_id: int | None
    credit_card_id: int | None
    ignore_in_totals: bool
    tag_ids: frozenset[int]


def _validate_months(months: int) -> None:
    if not (MIN_PROJECTION_MONTHS <= months <= MAX_PROJECTION_MONTHS):
        raise DomainError(
            detail=(
                'O horizonte de projeção deve estar entre '
                f'{MIN_PROJECTION_MONTHS} e {MAX_PROJECTION_MONTHS} meses.'
            ),
            code='INVALID_PROJECTION_MONTHS',
            status_code=400,
        )


def _compute_opening_balance_cents(
    profile_id: int,
    window_start: date,
    included_account_ids: set[int],
    included_initial_cents: int,
) -> int:
    if not included_account_ids:
        return 0

    origin_agg = (
        Transaction.objects.filter(
            profile_id=profile_id,
            credit_card_id__isnull=True,
            account_id__in=included_account_ids,
            is_effective=True,
        )
        .annotate(
            eff_date=Coalesce(
                'date_effective',
                'date_due',
                output_field=DateField(),
            )
        )
        .filter(eff_date__lt=window_start)
        .aggregate(
            inflow=Coalesce(
                Sum('amount_cents', filter=Q(type=TransactionType.INCOME)),
                Value(0),
            ),
            outflow=Coalesce(
                Sum(
                    'amount_cents',
                    filter=Q(
                        type__in=[
                            TransactionType.EXPENSE,
                            TransactionType.TRANSFER,
                            TransactionType.INVOICE_PAYMENT,
                        ]
                    ),
                ),
                Value(0),
            ),
        )
    )
    dest_agg = (
        Transaction.objects.filter(
            profile_id=profile_id,
            type=TransactionType.TRANSFER,
            destination_account_id__in=included_account_ids,
            is_effective=True,
        )
        .annotate(
            eff_date=Coalesce(
                'date_effective',
                'date_due',
                output_field=DateField(),
            )
        )
        .filter(eff_date__lt=window_start)
        .aggregate(inflow=Coalesce(Sum('amount_cents'), Value(0)))
    )

    movements_cents = (
        int(origin_agg['inflow'])
        - int(origin_agg['outflow'])
        + int(dest_agg['inflow'])
    )
    return included_initial_cents + movements_cents


def _collect_materialized_account_movements(
    profile_id: int,
    window_start: date,
    window_end: date,
    date_reference: str,
    included_account_ids: set[int],
    month_index: dict[tuple[int, int], int],
    materialized_income: list[int],
    materialized_expense: list[int],
    card_invoices: list[int],
) -> None:
    if not included_account_ids:
        return

    pending_date_field = (
        F('date_transaction')
        if date_reference == 'transaction'
        else F('date_due')
    )
    bucket_date_expr = Case(
        When(
            is_effective=True,
            then=Coalesce(
                'date_effective',
                'date_due',
                output_field=DateField(),
            ),
        ),
        default=pending_date_field,
        output_field=DateField(),
    )

    rows = (
        Transaction.objects.filter(
            profile_id=profile_id,
            credit_card_id__isnull=True,
        )
        .filter(
            Q(account_id__in=included_account_ids)
            | Q(destination_account_id__in=included_account_ids)
        )
        .annotate(bucket_date=bucket_date_expr)
        .filter(bucket_date__gte=window_start, bucket_date__lte=window_end)
        .values_list(
            'type',
            'amount_cents',
            'account_id',
            'destination_account_id',
            'is_effective',
            'bucket_date',
        )
    )

    for (
        tx_type,
        amount_cents,
        account_id,
        dest_account_id,
        is_effective,
        bucket_date,
    ) in rows:
        idx = month_index.get((bucket_date.year, bucket_date.month))
        if idx is None:
            continue

        amount = int(amount_cents)
        if tx_type == TransactionType.INCOME:
            if account_id in included_account_ids:
                materialized_income[idx] += amount
        elif tx_type == TransactionType.EXPENSE:
            if account_id in included_account_ids:
                materialized_expense[idx] += amount
        elif tx_type == TransactionType.INVOICE_PAYMENT:
            if is_effective and account_id in included_account_ids:
                card_invoices[idx] += amount
        elif tx_type == TransactionType.TRANSFER:
            src_in = account_id in included_account_ids
            dst_in = dest_account_id in included_account_ids
            if src_in and not dst_in:
                materialized_expense[idx] += amount
            elif not src_in and dst_in:
                materialized_income[idx] += amount


def _collect_open_card_invoices(
    profile_id: int,
    window_start: date,
    window_end: date,
    included_account_ids: set[int],
    month_index: dict[tuple[int, int], int],
    card_invoices: list[int],
) -> None:
    if not included_account_ids or not django_apps.is_installed('apps.cards'):
        return

    try:
        open_invoices = list(
            CardInvoice.objects.filter(
                credit_card__profile_id=profile_id,
                credit_card__is_archived=False,
                credit_card__default_payment_account_id__in=(
                    included_account_ids
                ),
                due_date__gte=window_start,
                due_date__lte=window_end,
            )
            .exclude(status=InvoiceStatus.PAID)
            .values('id', 'due_date', 'carryover_credit_cents')
        )
    except OperationalError:
        return

    if not open_invoices:
        return

    invoice_ids = [inv['id'] for inv in open_invoices]
    items_by_inv: dict[int, tuple[int, int]] = {}
    tx_rows = (
        Transaction.objects.filter(
            invoice_id__in=invoice_ids,
            credit_card_id__isnull=False,
        )
        .values('invoice_id')
        .annotate(
            gross=Coalesce(
                Sum('amount_cents', filter=Q(type=TransactionType.EXPENSE)),
                Value(0),
            ),
            refunds=Coalesce(
                Sum('amount_cents', filter=Q(type=TransactionType.INCOME)),
                Value(0),
            ),
        )
    )
    for row in tx_rows:
        items_by_inv[int(row['invoice_id'])] = (
            int(row['gross']),
            int(row['refunds']),
        )

    paid_by_inv: dict[int, int] = {}
    pay_rows = (
        InvoicePayment.objects.filter(invoice_id__in=invoice_ids)
        .values('invoice_id')
        .annotate(paid=Coalesce(Sum('amount_cents'), Value(0)))
    )
    for row in pay_rows:
        paid_by_inv[int(row['invoice_id'])] = int(row['paid'])

    for inv in open_invoices:
        gross, refunds = items_by_inv.get(inv['id'], (0, 0))
        paid = paid_by_inv.get(inv['id'], 0)
        remaining = max(
            0,
            gross - refunds - int(inv['carryover_credit_cents']) - paid,
        )
        due_date: date = inv['due_date']
        idx = month_index.get((due_date.year, due_date.month))
        if idx is not None:
            card_invoices[idx] += remaining


def _compute_initial_step(
    start_date: date,
    scan_start: date,
    frequency: str,
    interval_count: int,
) -> int:
    if start_date >= scan_start or interval_count <= 0:
        return 0
    if frequency == RecurrenceFrequency.DAILY:
        return max(0, (scan_start - start_date).days // interval_count)
    if frequency == RecurrenceFrequency.WEEKLY:
        return max(
            0,
            (scan_start - start_date).days // (7 * interval_count),
        )
    if frequency == RecurrenceFrequency.BIWEEKLY:
        return max(
            0,
            (scan_start - start_date).days // (14 * interval_count),
        )
    if frequency == RecurrenceFrequency.MONTHLY:
        months_diff = (
            (scan_start.year - start_date.year) * 12
            + (scan_start.month - start_date.month)
            - 1
        )
        return max(0, months_diff // interval_count)
    if frequency == RecurrenceFrequency.YEARLY:
        years_diff = scan_start.year - start_date.year - 1
        return max(0, years_diff // interval_count)
    return 0


def _collect_virtual_fixed_recurrences(
    profile_id: int,
    window_start: date,
    scan_start: date,
    scan_end: date,
    included_account_ids: set[int],
    month_index: dict[tuple[int, int], int],
    virtual_income: list[int],
    virtual_expense: list[int],
    load_tags: bool,
) -> list[_ProjectedTxRecord]:
    rules = list(
        RecurrenceRule.objects.select_related('credit_card')
        .filter(
            profile_id=profile_id,
            kind=RecurrenceKind.FIXED,
            is_active=True,
            start_date__lte=scan_end,
        )
        .order_by('id')
    )
    if not rules:
        return []

    rule_ids = [rule.id for rule in rules]

    existing_by_rule: dict[int, set[date]] = {}
    for rule_id, occ_date in Transaction.objects.filter(
        recurrence_rule_id__in=rule_ids,
        occurrence_date__isnull=False,
    ).values_list('recurrence_rule_id', 'occurrence_date'):
        existing_by_rule.setdefault(rule_id, set()).add(occ_date)

    exceptions_by_rule: dict[int, set[date]] = {}
    for rule_id, occ_date in RecurrenceException.objects.filter(
        recurrence_rule_id__in=rule_ids,
    ).values_list('recurrence_rule_id', 'occurrence_date'):
        exceptions_by_rule.setdefault(rule_id, set()).add(occ_date)

    tags_by_rule: dict[int, list[int]] = (
        tx_services._load_rule_series_tags(rule_ids) if load_tags else {}
    )

    virtual_records: list[_ProjectedTxRecord] = []

    for rule in rules:
        effective_limit = (
            min(scan_end, rule.end_date)
            if rule.end_date is not None
            else scan_end
        )
        if rule.start_date > effective_limit:
            continue

        is_card_rule = rule.credit_card_id is not None
        if is_card_rule:
            if rule.credit_card is None or rule.credit_card.is_archived:
                continue
            rule_scan_start = min(window_start, scan_start) - timedelta(
                days=62
            )
        else:
            rule_scan_start = min(window_start, scan_start)

        existing_dates = existing_by_rule.get(rule.id, set())
        exception_dates = exceptions_by_rule.get(rule.id, set())
        rule_tags = frozenset(tags_by_rule.get(rule.id, ()))

        step = _compute_initial_step(
            start_date=rule.start_date,
            scan_start=rule_scan_start,
            frequency=rule.frequency,
            interval_count=rule.interval_count,
        )

        while True:
            occ_date = tx_services._advance_date(
                base_date=rule.start_date,
                step=step,
                frequency=rule.frequency,
                interval_count=rule.interval_count,
                day_of_month=rule.day_of_month,
            )
            if occ_date > effective_limit:
                break
            step += 1

            if occ_date in existing_dates or occ_date in exception_dates:
                continue

            if is_card_rule and rule.credit_card is not None:
                inv_year, inv_month = (
                    cards_services.resolve_invoice_period_for_purchase(
                        card=rule.credit_card,
                        purchase_date=occ_date,
                    )
                )
                _, inv_due_date = cards_services.compute_invoice_dates(
                    card=rule.credit_card,
                    year=inv_year,
                    month=inv_month,
                )
                idx = month_index.get((inv_due_date.year, inv_due_date.month))
                if (
                    idx is not None
                    and rule.credit_card.default_payment_account_id
                    in included_account_ids
                ):
                    if rule.transaction_type == TransactionType.EXPENSE:
                        virtual_expense[idx] += rule.amount_cents
                    elif rule.transaction_type == TransactionType.INCOME:
                        virtual_income[idx] += rule.amount_cents

                if rule.transaction_type in (
                    TransactionType.INCOME,
                    TransactionType.EXPENSE,
                ) and (idx is not None or inv_due_date >= scan_start):
                    virtual_records.append(
                        _ProjectedTxRecord(
                            tx_type=rule.transaction_type,
                            amount_cents=rule.amount_cents,
                            date_transaction=occ_date,
                            date_due=inv_due_date,
                            date_effective=None,
                            category_id=rule.category_id,
                            credit_card_id=rule.credit_card_id,
                            ignore_in_totals=rule.ignore_in_totals,
                            tag_ids=rule_tags,
                        )
                    )
            else:
                idx = month_index.get((occ_date.year, occ_date.month))
                if idx is not None:
                    if rule.transaction_type == TransactionType.INCOME:
                        if rule.account_id in included_account_ids:
                            virtual_income[idx] += rule.amount_cents
                    elif rule.transaction_type == TransactionType.EXPENSE:
                        if rule.account_id in included_account_ids:
                            virtual_expense[idx] += rule.amount_cents
                    elif rule.transaction_type == TransactionType.TRANSFER:
                        src_in = rule.account_id in included_account_ids
                        dst_in = (
                            rule.destination_account_id in included_account_ids
                        )
                        if src_in and not dst_in:
                            virtual_expense[idx] += rule.amount_cents
                        elif not src_in and dst_in:
                            virtual_income[idx] += rule.amount_cents

                if (
                    rule.transaction_type
                    in (TransactionType.INCOME, TransactionType.EXPENSE)
                    and occ_date >= scan_start
                ):
                    virtual_records.append(
                        _ProjectedTxRecord(
                            tx_type=rule.transaction_type,
                            amount_cents=rule.amount_cents,
                            date_transaction=occ_date,
                            date_due=occ_date,
                            date_effective=None,
                            category_id=rule.category_id,
                            credit_card_id=None,
                            ignore_in_totals=rule.ignore_in_totals,
                            tag_ids=rule_tags,
                        )
                    )

    return virtual_records


def _load_candidate_budgets(
    profile_id: int,
    balance_config: BalanceConfigOut,
) -> list[Budget]:
    if not django_apps.is_installed('apps.budgets'):
        return []

    allowed_types: list[str] = []
    if balance_config.include_expense_budgets_in_forecast:
        allowed_types.append(BudgetType.EXPENSE)
    if balance_config.include_income_budgets_in_forecast:
        allowed_types.append(BudgetType.INCOME)
    if not allowed_types:
        return []

    try:
        return list(
            Budget.objects.filter(
                profile_id=profile_id,
                include_in_forecast=True,
                ignore_in_breakdown=False,
                budget_type__in=allowed_types,
            )
            .select_related('category')
            .prefetch_related('limit_history', 'budget_tags', 'budget_cards')
            .order_by('id')
        )
    except OperationalError:
        return []


def _budget_is_active_in_month(
    budget: Budget,
    target_month_str: str,
    month_start: date,
    month_end: date,
) -> bool:
    if budget.period_type == BudgetPeriodType.MONTHLY:
        if budget.start_month is None or budget.start_month > target_month_str:
            return False
        if not budget.is_archived and budget.archived_from_month is None:
            return True
        return (
            budget.archived_from_month is not None
            and budget.archived_from_month > target_month_str
        )

    if budget.period_type == BudgetPeriodType.CUSTOM:
        if (
            budget.is_archived
            or budget.custom_start_date is None
            or budget.custom_end_date is None
        ):
            return False
        return (
            budget.custom_start_date <= month_end
            and budget.custom_end_date >= month_start
        )

    return False


def _load_materialized_tx_records_for_budgets(
    profile_id: int,
    allowed_types: list[str],
    date_start: date,
    date_end: date,
    need_tags: bool,
) -> list[_ProjectedTxRecord]:
    rows = list(
        Transaction.objects.filter(
            profile_id=profile_id,
            type__in=allowed_types,
        )
        .filter(
            Q(date_due__gte=date_start, date_due__lte=date_end)
            | Q(
                date_transaction__gte=date_start,
                date_transaction__lte=date_end,
            )
            | Q(
                date_effective__gte=date_start,
                date_effective__lte=date_end,
            )
        )
        .values_list(
            'id',
            'type',
            'amount_cents',
            'date_transaction',
            'date_due',
            'date_effective',
            'category_id',
            'credit_card_id',
            'ignore_in_totals',
        )
    )
    if not rows:
        return []

    tags_by_tx: dict[int, set[int]] = {}
    if need_tags:
        tx_ids = [int(row[0]) for row in rows]
        for tx_id, tag_id in TransactionTag.objects.filter(
            transaction_id__in=tx_ids
        ).values_list('transaction_id', 'tag_id'):
            tags_by_tx.setdefault(int(tx_id), set()).add(int(tag_id))

    return [
        _ProjectedTxRecord(
            tx_type=row[1],
            amount_cents=int(row[2]),
            date_transaction=row[3],
            date_due=row[4],
            date_effective=row[5],
            category_id=row[6],
            credit_card_id=row[7],
            ignore_in_totals=bool(row[8]),
            tag_ids=frozenset(tags_by_tx.get(int(row[0]), ())),
        )
        for row in rows
    ]


def _record_ref_date(
    record: _ProjectedTxRecord,
    date_reference: str,
) -> date:
    if date_reference == BudgetDateReference.TRANSACTION:
        return record.date_transaction
    if date_reference == BudgetDateReference.EFFECTIVE:
        return record.date_effective or record.date_due
    return record.date_due


def _compute_budget_scope_projected_cents(
    budget: Budget,
    period_start: date,
    period_end: date,
    allowed_category_ids: set[int] | None,
    budget_tag_ids: frozenset[int],
    budget_card_ids: frozenset[int],
    records: list[_ProjectedTxRecord],
) -> int:
    total = 0
    for rec in records:
        if rec.tx_type != budget.budget_type:
            continue
        if not budget.include_ignored_transactions and rec.ignore_in_totals:
            continue
        ref_date = _record_ref_date(rec, budget.date_reference)
        if ref_date < period_start or ref_date > period_end:
            continue
        if allowed_category_ids is not None:
            if rec.category_id not in allowed_category_ids:
                continue
        if budget_tag_ids and not (rec.tag_ids & budget_tag_ids):
            continue
        if budget_card_ids and rec.credit_card_id not in budget_card_ids:
            continue
        total += rec.amount_cents
    return total


def _apply_projected_budgets(
    profile_id: int,
    periods: list[tuple[int, int]],
    budgets: list[Budget],
    balance_config: BalanceConfigOut,
    scan_start: date,
    scan_end: date,
    virtual_records: list[_ProjectedTxRecord],
    materialized_income: list[int],
    virtual_income: list[int],
    budget_income: list[int],
    budget_expense: list[int],
) -> None:
    if not budgets:
        return

    mode = balance_config.budget_forecast_mode
    need_remaining = mode == 'remaining_only'

    budget_tags_map: dict[int, frozenset[int]] = {
        b.id: frozenset(bt.tag_id for bt in b.budget_tags.all())
        for b in budgets
    }
    budget_cards_map: dict[int, frozenset[int]] = {
        b.id: frozenset(bc.credit_card_id for bc in b.budget_cards.all())
        for b in budgets
    }

    all_records: list[_ProjectedTxRecord] = []
    allowed_cats_map: dict[int, set[int] | None] = {}

    if need_remaining:
        children_by_parent: dict[int, set[int]] = {}
        for cat_id, parent_id in Category.objects.filter(
            profile_id=profile_id,
            parent_id__isnull=False,
        ).values_list('id', 'parent_id'):
            children_by_parent.setdefault(parent_id, set()).add(cat_id)

        for b in budgets:
            if b.scope == BudgetScope.GENERAL:
                allowed_cats_map[b.id] = None
            elif b.scope == BudgetScope.SUBCATEGORY:
                allowed_cats_map[b.id] = (
                    {b.category_id} if b.category_id is not None else set()
                )
            else:
                if b.category_id is not None:
                    allowed_cats_map[b.id] = {
                        b.category_id,
                        *children_by_parent.get(b.category_id, set()),
                    }
                else:
                    allowed_cats_map[b.id] = set()

        allowed_types = sorted({b.budget_type for b in budgets})
        need_tags = any(bool(tags) for tags in budget_tags_map.values())
        mat_records = _load_materialized_tx_records_for_budgets(
            profile_id=profile_id,
            allowed_types=allowed_types,
            date_start=scan_start,
            date_end=scan_end,
            need_tags=need_tags,
        )
        all_records = [*mat_records, *virtual_records]

    applied_custom_budget_ids: set[int] = set()

    for idx, (year, month) in enumerate(periods):
        target_month_str = f'{year:04d}-{month:02d}'
        month_start, month_end = _month_bounds(year, month)
        base_income_cents = materialized_income[idx] + virtual_income[idx]

        for budget in budgets:
            if not _budget_is_active_in_month(
                budget=budget,
                target_month_str=target_month_str,
                month_start=month_start,
                month_end=month_end,
            ):
                continue

            if budget.period_type == BudgetPeriodType.CUSTOM:
                if budget.id in applied_custom_budget_ids:
                    continue
                applied_custom_budget_ids.add(budget.id)
                period_start = budget.custom_start_date or month_start
                period_end = budget.custom_end_date or month_end
            else:
                period_start = month_start
                period_end = month_end

            if budget.is_percentage_of_income:
                if budget.percentage_of_income_bps and base_income_cents > 0:
                    limit_cents = (
                        base_income_cents * budget.percentage_of_income_bps
                        + 5000
                    ) // 10000
                else:
                    limit_cents = 0
            else:
                limit_cents = budgets_services._resolve_effective_limit(
                    budget,
                    target_month_str,
                )

            if mode == 'total_marked':
                contribution = max(0, limit_cents)
            else:
                already_projected = _compute_budget_scope_projected_cents(
                    budget=budget,
                    period_start=period_start,
                    period_end=period_end,
                    allowed_category_ids=allowed_cats_map.get(budget.id),
                    budget_tag_ids=budget_tags_map[budget.id],
                    budget_card_ids=budget_cards_map[budget.id],
                    records=all_records,
                )
                contribution = max(0, limit_cents - already_projected)

            if budget.budget_type == BudgetType.INCOME:
                budget_income[idx] += contribution
            elif budget.budget_type == BudgetType.EXPENSE:
                budget_expense[idx] += contribution


def get_balance_projection(
    profile_id: int,
    start_year: int | None = None,
    start_month: int | None = None,
    months: int = 12,
    include_opening_balance: bool = True,
    include_budgets: bool = True,
    date_reference: str = 'due',
) -> BalanceProjectionOut:
    """Compute a strictly read-only monthly balance projection."""
    resolved_year, resolved_month = _resolve_period(start_year, start_month)
    _validate_months(months)
    _validate_date_reference(date_reference)

    periods = [
        _add_months(resolved_year, resolved_month, offset)
        for offset in range(months)
    ]
    _validate_period(*periods[-1])

    window_start, _ = _month_bounds(*periods[0])
    _, window_end = _month_bounds(*periods[-1])
    month_index: dict[tuple[int, int], int] = {
        ym: idx for idx, ym in enumerate(periods)
    }

    prefs = profile_services.get_profile_preferences(profile_id)
    balance_config = prefs.balance_config

    active_accounts = list(
        Account.objects.filter(
            profile_id=profile_id,
            is_archived=False,
        ).values('id', 'initial_balance_cents', 'include_in_balance')
    )
    included_account_ids = {
        int(acc['id'])
        for acc in active_accounts
        if bool(acc['include_in_balance'])
    }
    included_initial_cents = sum(
        int(acc['initial_balance_cents'])
        for acc in active_accounts
        if bool(acc['include_in_balance'])
    )

    actual_opening_balance_cents = _compute_opening_balance_cents(
        profile_id=profile_id,
        window_start=window_start,
        included_account_ids=included_account_ids,
        included_initial_cents=included_initial_cents,
    )
    opening_balance_cents = (
        actual_opening_balance_cents if include_opening_balance else 0
    )

    materialized_income = [0] * months
    materialized_expense = [0] * months
    virtual_income = [0] * months
    virtual_expense = [0] * months
    card_invoices = [0] * months
    budget_income = [0] * months
    budget_expense = [0] * months

    _collect_materialized_account_movements(
        profile_id=profile_id,
        window_start=window_start,
        window_end=window_end,
        date_reference=date_reference,
        included_account_ids=included_account_ids,
        month_index=month_index,
        materialized_income=materialized_income,
        materialized_expense=materialized_expense,
        card_invoices=card_invoices,
    )

    _collect_open_card_invoices(
        profile_id=profile_id,
        window_start=window_start,
        window_end=window_end,
        included_account_ids=included_account_ids,
        month_index=month_index,
        card_invoices=card_invoices,
    )

    candidate_budgets = (
        _load_candidate_budgets(profile_id, balance_config)
        if include_budgets
        else []
    )
    scan_start = window_start
    scan_end = window_end
    for budget in candidate_budgets:
        if (
            budget.period_type == BudgetPeriodType.CUSTOM
            and not budget.is_archived
            and budget.custom_start_date is not None
            and budget.custom_end_date is not None
            and budget.custom_start_date <= window_end
            and budget.custom_end_date >= window_start
        ):
            if budget.custom_start_date < scan_start:
                scan_start = budget.custom_start_date
            if budget.custom_end_date > scan_end:
                scan_end = budget.custom_end_date

    need_rule_tags = bool(
        candidate_budgets
        and balance_config.budget_forecast_mode == 'remaining_only'
        and any(b.budget_tags.all() for b in candidate_budgets)
    )

    virtual_records = _collect_virtual_fixed_recurrences(
        profile_id=profile_id,
        window_start=window_start,
        scan_start=scan_start,
        scan_end=scan_end,
        included_account_ids=included_account_ids,
        month_index=month_index,
        virtual_income=virtual_income,
        virtual_expense=virtual_expense,
        load_tags=need_rule_tags,
    )

    if candidate_budgets:
        _apply_projected_budgets(
            profile_id=profile_id,
            periods=periods,
            budgets=candidate_budgets,
            balance_config=balance_config,
            scan_start=scan_start,
            scan_end=scan_end,
            virtual_records=virtual_records,
            materialized_income=materialized_income,
            virtual_income=virtual_income,
            budget_income=budget_income,
            budget_expense=budget_expense,
        )

    today = timezone.localdate()
    running_balance = opening_balance_cents
    points: list[BalanceProjectionMonthOut] = []

    for idx, (year, month) in enumerate(periods):
        income_cents = (
            materialized_income[idx] + virtual_income[idx] + budget_income[idx]
        )
        expense_cents = (
            materialized_expense[idx]
            + virtual_expense[idx]
            + card_invoices[idx]
            + budget_expense[idx]
        )
        net_cents = income_cents - expense_cents
        projected_balance_cents = running_balance + net_cents
        running_balance = projected_balance_cents

        points.append(
            BalanceProjectionMonthOut(
                month=f'{year:04d}-{month:02d}',
                year=year,
                month_number=month,
                label=f'{MONTH_LABELS_PT_BR[month]}/{year % 100:02d}',
                is_current_month=(year == today.year and month == today.month),
                income_cents=income_cents,
                expense_cents=expense_cents,
                net_cents=net_cents,
                projected_balance_cents=projected_balance_cents,
                materialized_income_cents=materialized_income[idx],
                virtual_recurrence_income_cents=virtual_income[idx],
                budget_income_cents=budget_income[idx],
                materialized_expense_cents=materialized_expense[idx],
                virtual_recurrence_expense_cents=virtual_expense[idx],
                card_invoices_cents=card_invoices[idx],
                budget_expense_cents=budget_expense[idx],
            )
        )

    ending_balance_cents = points[-1].projected_balance_cents
    lowest_point = min(points, key=lambda p: p.projected_balance_cents)
    highest_point = max(points, key=lambda p: p.projected_balance_cents)
    total_income_cents = sum(p.income_cents for p in points)
    total_expense_cents = sum(p.expense_cents for p in points)
    total_net_cents = total_income_cents - total_expense_cents

    return BalanceProjectionOut(
        start_year=resolved_year,
        start_month=resolved_month,
        months_count=months,
        include_opening_balance=include_opening_balance,
        include_budgets=include_budgets,
        budget_forecast_mode=balance_config.budget_forecast_mode,
        opening_balance_cents=opening_balance_cents,
        actual_opening_balance_cents=actual_opening_balance_cents,
        ending_balance_cents=ending_balance_cents,
        lowest_balance_cents=lowest_point.projected_balance_cents,
        lowest_balance_month=lowest_point.month,
        highest_balance_cents=highest_point.projected_balance_cents,
        highest_balance_month=highest_point.month,
        total_income_cents=total_income_cents,
        total_expense_cents=total_expense_cents,
        total_net_cents=total_net_cents,
        has_negative_balance=lowest_point.projected_balance_cents < 0,
        points=points,
    )
