import calendar
from dataclasses import dataclass
from datetime import date

from core.exceptions import DomainError
from django.db import connection, transaction
from django.db.models import Max, Q
from django.utils import timezone

from apps.accounts.models import Account
from apps.accounts.schemas import (
    AccountIn,
    AccountPatchIn,
    AccountReorderIn,
    AccountsListOut,
    AccountsTotalsOut,
    AccountSummaryOut,
    AdjustBalanceIn,
)

VALID_DATE_REFERENCES = frozenset({'transaction', 'due', 'effective'})


@dataclass(frozen=True)
class AccountMonthMetrics:
    opening_balance_cents: int
    income_cents: int
    expense_cents: int
    transfer_in_cents: int
    transfer_out_cents: int
    current_balance_cents: int
    projected_balance_cents: int
    income_effective_cents: int = 0
    expense_effective_cents: int = 0


def _zero_metrics(initial_balance_cents: int) -> AccountMonthMetrics:
    return AccountMonthMetrics(
        opening_balance_cents=initial_balance_cents,
        income_cents=0,
        expense_cents=0,
        transfer_in_cents=0,
        transfer_out_cents=0,
        current_balance_cents=initial_balance_cents,
        projected_balance_cents=initial_balance_cents,
        income_effective_cents=0,
        expense_effective_cents=0,
    )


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


def _transactions_table_exists() -> bool:
    return 'transactions' in connection.introspection.table_names()


def _cards_tables_exist() -> bool:
    tables = set(connection.introspection.table_names())
    return {'credit_cards', 'card_invoices', 'invoice_payments'}.issubset(
        tables
    )


def _ensure_recurrences_materialized(
    profile_id: int,
    up_to_date: date,
) -> bool:
    if not _transactions_table_exists():
        return False
    try:
        from apps.transactions.services import ensure_materialized
    except ImportError:
        return True
    ensure_materialized(profile_id=profile_id, up_to_date=up_to_date)
    return True


def _fetch_account_metrics(
    profile_id: int,
    year: int,
    month: int,
    account_id: int | None = None,
) -> dict[int, AccountMonthMetrics]:
    month_start, month_end = _month_bounds(year, month)
    if not _ensure_recurrences_materialized(profile_id, month_end):
        return {}

    month_start_iso = month_start.isoformat()
    month_end_iso = month_end.isoformat()

    origin_account_filter = 'AND t.account_id = %s' if account_id else ''
    dest_account_filter = (
        'AND t.destination_account_id = %s' if account_id else ''
    )
    outer_account_filter = 'AND a.id = %s' if account_id else ''
    has_cards = _cards_tables_exist()
    unpaid_invoices_cte = (
        """,
        unpaid_invoices_by_account AS (
            SELECT
                cc.default_payment_account_id AS account_id,
                SUM(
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
                    END
                ) AS unpaid_invoice_cents
            FROM card_invoices ci
            INNER JOIN credit_cards cc ON cc.id = ci.credit_card_id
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
              AND ci.status != 'paid'
              AND ci.due_date <= %s
            GROUP BY cc.default_payment_account_id
        )"""
        if has_cards
        else ''
    )
    unpaid_invoices_join = (
        'LEFT JOIN unpaid_invoices_by_account u ON u.account_id = a.id'
        if has_cards
        else ''
    )
    unpaid_invoices_sub = (
        '- COALESCE(MAX(u.unpaid_invoice_cents), 0)' if has_cards else ''
    )

    sql = f"""
        WITH account_movements AS (
            SELECT
                t.account_id AS account_id,
                t.type AS tx_type,
                t.is_effective AS is_effective,
                COALESCE(t.date_effective, t.date_due) AS eff_date,
                t.date_due AS date_due,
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
              {origin_account_filter}

            UNION ALL

            SELECT
                t.destination_account_id AS account_id,
                t.type AS tx_type,
                t.is_effective AS is_effective,
                COALESCE(t.date_effective, t.date_due) AS eff_date,
                t.date_due AS date_due,
                t.amount_cents AS signed_cents,
                t.amount_cents AS amount_cents,
                'destination' AS side
            FROM transactions t
            WHERE t.profile_id = %s
              AND t.type = 'transfer'
              AND t.destination_account_id IS NOT NULL
              {dest_account_filter}
        ){unpaid_invoices_cte}
        SELECT
            a.id,
            a.initial_balance_cents + COALESCE(SUM(
                CASE
                    WHEN m.is_effective = TRUE AND m.eff_date < %s
                    THEN m.signed_cents
                    ELSE 0
                END
            ), 0) AS opening_balance_cents,
            COALESCE(SUM(
                CASE
                    WHEN m.tx_type = 'income'
                     AND m.side = 'origin'
                     AND m.date_due BETWEEN %s AND %s
                    THEN m.amount_cents
                    ELSE 0
                END
            ), 0) AS income_cents,
            COALESCE(SUM(
                CASE
                    WHEN m.tx_type = 'expense'
                     AND m.side = 'origin'
                     AND m.date_due BETWEEN %s AND %s
                    THEN m.amount_cents
                    ELSE 0
                END
            ), 0) AS expense_cents,
            COALESCE(SUM(
                CASE
                    WHEN m.tx_type = 'transfer'
                     AND m.side = 'destination'
                     AND m.date_due BETWEEN %s AND %s
                    THEN m.amount_cents
                    ELSE 0
                END
            ), 0) AS transfer_in_cents,
            COALESCE(SUM(
                CASE
                    WHEN m.tx_type = 'transfer'
                     AND m.side = 'origin'
                     AND m.date_due BETWEEN %s AND %s
                    THEN m.amount_cents
                    ELSE 0
                END
            ), 0) AS transfer_out_cents,
            a.initial_balance_cents + COALESCE(SUM(
                CASE
                    WHEN m.is_effective = TRUE AND m.eff_date <= %s
                    THEN m.signed_cents
                    ELSE 0
                END
            ), 0) AS current_balance_cents,
            a.initial_balance_cents + COALESCE(SUM(
                CASE
                    WHEN m.is_effective = TRUE AND m.eff_date <= %s
                    THEN m.signed_cents
                    WHEN m.is_effective = FALSE AND m.date_due <= %s
                    THEN m.signed_cents
                    ELSE 0
                END
            ), 0) {unpaid_invoices_sub} AS projected_balance_cents,
            COALESCE(SUM(
                CASE
                    WHEN m.tx_type = 'income'
                     AND m.side = 'origin'
                     AND m.is_effective = TRUE
                     AND m.eff_date BETWEEN %s AND %s
                    THEN m.amount_cents
                    ELSE 0
                END
            ), 0) AS income_effective_cents,
            COALESCE(SUM(
                CASE
                    WHEN m.tx_type = 'expense'
                     AND m.side = 'origin'
                     AND m.is_effective = TRUE
                     AND m.eff_date BETWEEN %s AND %s
                    THEN m.amount_cents
                    ELSE 0
                END
            ), 0) AS expense_effective_cents
        FROM accounts a
        LEFT JOIN account_movements m ON m.account_id = a.id
        {unpaid_invoices_join}
        WHERE a.profile_id = %s
          {outer_account_filter}
        GROUP BY a.id, a.initial_balance_cents
    """

    params: list[int | str] = [profile_id]
    if account_id is not None:
        params.append(account_id)
    params.append(profile_id)
    if account_id is not None:
        params.append(account_id)
    if has_cards:
        params.extend([profile_id, month_end_iso])

    params.extend(
        [
            month_start_iso,
            month_start_iso,
            month_end_iso,
            month_start_iso,
            month_end_iso,
            month_start_iso,
            month_end_iso,
            month_start_iso,
            month_end_iso,
            month_end_iso,
            month_end_iso,
            month_end_iso,
            month_start_iso,
            month_end_iso,
            month_start_iso,
            month_end_iso,
            profile_id,
        ]
    )
    if account_id is not None:
        params.append(account_id)

    with connection.cursor() as cursor:
        cursor.execute(sql, params)
        rows = cursor.fetchall()

    return {
        int(row[0]): AccountMonthMetrics(
            opening_balance_cents=int(row[1]),
            income_cents=int(row[2]),
            expense_cents=int(row[3]),
            transfer_in_cents=int(row[4]),
            transfer_out_cents=int(row[5]),
            current_balance_cents=int(row[6]),
            projected_balance_cents=int(row[7]),
            income_effective_cents=int(row[8]),
            expense_effective_cents=int(row[9]),
        )
        for row in rows
    }


def _get_effective_balance_at_date(
    account: Account,
    target_date: date,
) -> int:
    if not _ensure_recurrences_materialized(account.profile_id, target_date):
        return account.initial_balance_cents

    target_date_iso = target_date.isoformat()
    sql = """
        WITH account_movements AS (
            SELECT
                CASE
                    WHEN t.type = 'income' THEN t.amount_cents
                    WHEN t.type IN ('expense', 'transfer', 'invoice_payment')
                        THEN -t.amount_cents
                    ELSE 0
                END AS signed_cents
            FROM transactions t
            WHERE t.profile_id = %s
              AND t.credit_card_id IS NULL
              AND t.account_id = %s
              AND t.is_effective = TRUE
              AND COALESCE(t.date_effective, t.date_due) <= %s

            UNION ALL

            SELECT
                t.amount_cents AS signed_cents
            FROM transactions t
            WHERE t.profile_id = %s
              AND t.type = 'transfer'
              AND t.destination_account_id = %s
              AND t.is_effective = TRUE
              AND COALESCE(t.date_effective, t.date_due) <= %s
        )
        SELECT COALESCE(SUM(signed_cents), 0)
        FROM account_movements
    """
    params = [
        account.profile_id,
        account.id,
        target_date_iso,
        account.profile_id,
        account.id,
        target_date_iso,
    ]
    with connection.cursor() as cursor:
        cursor.execute(sql, params)
        row = cursor.fetchone()

    movements_cents = int(row[0]) if row and row[0] is not None else 0
    return account.initial_balance_cents + movements_cents


def get_transfers_summary(
    profile_id: int,
    date_start: date,
    date_end: date,
    date_reference: str = 'due',
    include_pending: bool = True,
) -> dict[str, int]:
    if date_reference not in VALID_DATE_REFERENCES:
        raise DomainError(
            detail='Data de referência inválida.',
            code='INVALID_DATE_REFERENCE',
            status_code=400,
        )
    if date_end < date_start:
        raise DomainError(
            detail='A data final deve ser maior ou igual à data inicial.',
            code='INVALID_DATE_RANGE',
            status_code=400,
        )

    if not _ensure_recurrences_materialized(profile_id, date_end):
        return {
            'saved_cents': 0,
            'withdrawal_cents': 0,
            'neutral_transfer_cents': 0,
        }

    sql = """
        SELECT
            COALESCE(SUM(
                CASE
                    WHEN src.include_in_balance = TRUE
                     AND dst.include_in_balance = FALSE
                    THEN t.amount_cents
                    ELSE 0
                END
            ), 0) AS saved_cents,
            COALESCE(SUM(
                CASE
                    WHEN src.include_in_balance = FALSE
                     AND dst.include_in_balance = TRUE
                    THEN t.amount_cents
                    ELSE 0
                END
            ), 0) AS withdrawal_cents,
            COALESCE(SUM(
                CASE
                    WHEN src.include_in_balance = dst.include_in_balance
                    THEN t.amount_cents
                    ELSE 0
                END
            ), 0) AS neutral_transfer_cents
        FROM transactions t
        INNER JOIN accounts src ON src.id = t.account_id
        INNER JOIN accounts dst ON dst.id = t.destination_account_id
        WHERE t.profile_id = %s
          AND t.type = 'transfer'
          AND (%s = TRUE OR t.is_effective = TRUE)
          AND (
              CASE %s
                  WHEN 'transaction' THEN t.date_transaction
                  WHEN 'effective' THEN COALESCE(t.date_effective, t.date_due)
                  ELSE t.date_due
              END
          ) BETWEEN %s AND %s
    """
    params = [
        profile_id,
        bool(include_pending),
        date_reference,
        date_start.isoformat(),
        date_end.isoformat(),
    ]
    with connection.cursor() as cursor:
        cursor.execute(sql, params)
        row = cursor.fetchone()

    if row is None:
        return {
            'saved_cents': 0,
            'withdrawal_cents': 0,
            'neutral_transfer_cents': 0,
        }
    return {
        'saved_cents': int(row[0]),
        'withdrawal_cents': int(row[1]),
        'neutral_transfer_cents': int(row[2]),
    }


def _get_account_or_404(profile_id: int, account_id: int) -> Account:
    account = Account.objects.filter(
        pk=account_id,
        profile_id=profile_id,
    ).first()
    if account is None:
        raise DomainError(
            detail='Conta não encontrada.',
            code='ACCOUNT_NOT_FOUND',
            status_code=404,
        )
    return account


def _clear_other_defaults(
    profile_id: int,
    exclude_id: int | None = None,
) -> None:
    qs = Account.objects.filter(profile_id=profile_id, is_default=True)
    if exclude_id is not None:
        qs = qs.exclude(pk=exclude_id)
    qs.update(is_default=False, updated_at=timezone.now())


def build_account_summary(
    account: Account,
    year: int | None = None,
    month: int | None = None,
    metrics: AccountMonthMetrics | None = None,
) -> AccountSummaryOut:
    if metrics is None:
        resolved_year, resolved_month = _resolve_period(year, month)
        metrics_map = _fetch_account_metrics(
            profile_id=account.profile_id,
            year=resolved_year,
            month=resolved_month,
            account_id=account.id,
        )
        metrics = metrics_map.get(
            account.id,
            _zero_metrics(account.initial_balance_cents),
        )

    return AccountSummaryOut(
        id=account.id,
        name=account.name,
        account_type=account.account_type,
        institution=account.institution,
        icon=account.icon,
        color=account.color,
        initial_balance_cents=account.initial_balance_cents,
        include_in_balance=account.include_in_balance,
        is_default=account.is_default,
        is_archived=account.is_archived,
        display_order=account.display_order,
        opening_balance_cents=metrics.opening_balance_cents,
        income_cents=metrics.income_cents,
        expense_cents=metrics.expense_cents,
        transfer_in_cents=metrics.transfer_in_cents,
        transfer_out_cents=metrics.transfer_out_cents,
        current_balance_cents=metrics.current_balance_cents,
        projected_balance_cents=metrics.projected_balance_cents,
    )


def list_accounts(
    profile_id: int,
    year: int | None = None,
    month: int | None = None,
    search: str | None = None,
    include_archived: bool = False,
) -> AccountsListOut:
    resolved_year, resolved_month = _resolve_period(year, month)

    qs = Account.objects.filter(profile_id=profile_id)
    if not include_archived:
        qs = qs.filter(is_archived=False)

    if search:
        term = search.strip()
        if term:
            qs = qs.filter(
                Q(name__icontains=term) | Q(institution__icontains=term)
            )

    accounts = list(qs.order_by('display_order', '-is_default', 'name'))
    metrics_by_account = (
        _fetch_account_metrics(
            profile_id=profile_id,
            year=resolved_year,
            month=resolved_month,
        )
        if accounts
        else {}
    )

    items: list[AccountSummaryOut] = []
    income_effective_total = 0
    expense_effective_total = 0
    current_balance_total = 0
    projected_balance_total = 0
    all_accounts_balance_total = 0

    for account in accounts:
        metrics = metrics_by_account.get(
            account.id,
            _zero_metrics(account.initial_balance_cents),
        )
        summary = build_account_summary(
            account=account,
            year=resolved_year,
            month=resolved_month,
            metrics=metrics,
        )
        items.append(summary)
        all_accounts_balance_total += metrics.current_balance_cents
        if account.include_in_balance:
            income_effective_total += metrics.income_effective_cents
            expense_effective_total += metrics.expense_effective_cents
            current_balance_total += metrics.current_balance_cents
            projected_balance_total += metrics.projected_balance_cents

    totals = AccountsTotalsOut(
        income_effective_cents=income_effective_total,
        expense_effective_cents=expense_effective_total,
        current_balance_cents=current_balance_total,
        projected_balance_cents=projected_balance_total,
        all_accounts_balance_cents=all_accounts_balance_total,
    )
    return AccountsListOut(items=items, totals=totals)


def get_account_summary(
    profile_id: int,
    account_id: int,
    year: int | None = None,
    month: int | None = None,
) -> AccountSummaryOut:
    account = _get_account_or_404(profile_id=profile_id, account_id=account_id)
    return build_account_summary(account, year=year, month=month)


@transaction.atomic
def adjust_account_balance(
    profile_id: int,
    account_id: int,
    payload: AdjustBalanceIn,
) -> AccountSummaryOut:
    account = _get_account_or_404(profile_id=profile_id, account_id=account_id)
    current_at_date = _get_effective_balance_at_date(
        account=account,
        target_date=payload.date,
    )
    delta = payload.target_balance_cents - current_at_date

    if delta != 0:
        try:
            from apps.transactions.services import create_balance_adjustment
        except ImportError as exc:
            raise DomainError(
                detail=(
                    'Módulo de lançamentos indisponível para ajuste de saldo.'
                ),
                code='TRANSACTIONS_UNAVAILABLE',
                status_code=503,
            ) from exc

        description = payload.description.strip() or 'Ajuste de saldo'
        create_balance_adjustment(
            profile_id=profile_id,
            account_id=account.id,
            delta_cents=delta,
            adj_date=payload.date,
            description=description,
            category_id=payload.category_id,
        )

    return get_account_summary(
        profile_id=profile_id,
        account_id=account.id,
        year=payload.date.year,
        month=payload.date.month,
    )


@transaction.atomic
def create_account(
    profile_id: int,
    payload: AccountIn,
) -> AccountSummaryOut:
    name = payload.name.strip()
    if not name:
        raise DomainError(
            detail='O nome da conta é obrigatório.',
            code='INVALID_ACCOUNT_NAME',
            status_code=400,
        )

    duplicate = Account.objects.filter(
        profile_id=profile_id,
        name__iexact=name,
    ).exists()
    if duplicate:
        raise DomainError(
            detail='Já existe uma conta com este nome neste perfil.',
            code='DUPLICATE_ACCOUNT_NAME',
            status_code=409,
        )

    institution = (
        payload.institution.strip() or None
        if payload.institution is not None
        else None
    )

    if payload.is_default:
        _clear_other_defaults(profile_id=profile_id)

    max_order = (
        Account.objects.filter(profile_id=profile_id).aggregate(
            max_order=Max('display_order')
        )['max_order']
        or 0
    )
    next_display_order = max_order + 1 if max_order > 0 else 0

    account = Account.objects.create(
        profile_id=profile_id,
        name=name,
        account_type=payload.account_type,
        institution=institution,
        icon=payload.icon.strip() or 'landmark',
        color=payload.color.strip() or '#2563EB',
        initial_balance_cents=payload.initial_balance_cents,
        include_in_balance=payload.include_in_balance,
        is_default=payload.is_default,
        is_archived=False,
        display_order=next_display_order,
    )
    return build_account_summary(
        account,
        metrics=_zero_metrics(account.initial_balance_cents),
    )


@transaction.atomic
def update_account(
    profile_id: int,
    account_id: int,
    payload: AccountPatchIn,
) -> AccountSummaryOut:
    account = _get_account_or_404(profile_id=profile_id, account_id=account_id)
    data = payload.model_dump(exclude_unset=True)

    if 'name' in data:
        raw_name = data['name']
        name = raw_name.strip() if raw_name is not None else ''
        if not name:
            raise DomainError(
                detail='O nome da conta é obrigatório.',
                code='INVALID_ACCOUNT_NAME',
                status_code=400,
            )
        duplicate = (
            Account.objects.filter(profile_id=profile_id, name__iexact=name)
            .exclude(pk=account.pk)
            .exists()
        )
        if duplicate:
            raise DomainError(
                detail='Já existe uma conta com este nome neste perfil.',
                code='DUPLICATE_ACCOUNT_NAME',
                status_code=409,
            )
        account.name = name

    if 'account_type' in data and data['account_type'] is not None:
        account.account_type = data['account_type']

    if 'institution' in data:
        raw_institution = data['institution']
        account.institution = (
            raw_institution.strip() or None
            if raw_institution is not None
            else None
        )

    if 'icon' in data and data['icon'] is not None:
        icon = data['icon'].strip()
        if not icon:
            raise DomainError(
                detail='O ícone da conta não pode ser vazio.',
                code='INVALID_ACCOUNT_ICON',
                status_code=400,
            )
        account.icon = icon

    if 'color' in data and data['color'] is not None:
        color = data['color'].strip()
        if not color:
            raise DomainError(
                detail='A cor da conta não pode ser vazia.',
                code='INVALID_ACCOUNT_COLOR',
                status_code=400,
            )
        account.color = color

    if (
        'initial_balance_cents' in data
        and data['initial_balance_cents'] is not None
    ):
        account.initial_balance_cents = data['initial_balance_cents']

    if 'include_in_balance' in data and data['include_in_balance'] is not None:
        account.include_in_balance = data['include_in_balance']

    if 'is_default' in data and data['is_default'] is not None:
        if data['is_default']:
            if account.is_archived:
                raise DomainError(
                    detail=(
                        'Não é possível definir uma conta arquivada '
                        'como padrão.'
                    ),
                    code='ARCHIVED_ACCOUNT_DEFAULT',
                    status_code=400,
                )
            _clear_other_defaults(profile_id=profile_id, exclude_id=account.pk)
            account.is_default = True
        else:
            account.is_default = False

    account.save()
    return build_account_summary(account)


@transaction.atomic
def toggle_archive_account(
    profile_id: int,
    account_id: int,
) -> AccountSummaryOut:
    account = _get_account_or_404(profile_id=profile_id, account_id=account_id)
    account.is_archived = not account.is_archived
    if account.is_archived and account.is_default:
        account.is_default = False
    account.save(update_fields=['is_archived', 'is_default', 'updated_at'])
    return build_account_summary(account)


@transaction.atomic
def reorder_accounts(
    profile_id: int,
    payload: AccountReorderIn,
    year: int | None = None,
    month: int | None = None,
    include_archived: bool = False,
) -> list[AccountSummaryOut]:
    account_ids = list(payload.account_ids)
    if not account_ids:
        raise DomainError(
            detail='Informe ao menos uma conta para reordenar.',
            code='EMPTY_ACCOUNT_IDS',
            status_code=400,
        )
    if len(set(account_ids)) != len(account_ids):
        raise DomainError(
            detail='A lista de contas contém IDs duplicados.',
            code='DUPLICATE_ACCOUNT_IDS',
            status_code=400,
        )

    profile_accounts = list(
        Account.objects.filter(profile_id=profile_id).order_by(
            'display_order',
            '-is_default',
            'name',
            'id',
        )
    )
    by_id = {acc.id: acc for acc in profile_accounts}
    missing_ids = [aid for aid in account_ids if aid not in by_id]
    if missing_ids:
        raise DomainError(
            detail='Uma ou mais contas não foram encontradas neste perfil.',
            code='ACCOUNT_NOT_FOUND',
            status_code=404,
        )

    requested_set = set(account_ids)
    ordered_accounts = [by_id[aid] for aid in account_ids] + [
        acc for acc in profile_accounts if acc.id not in requested_set
    ]
    now = timezone.now()
    for idx, acc in enumerate(ordered_accounts, start=1):
        acc.display_order = idx
        acc.updated_at = now

    Account.objects.bulk_update(
        ordered_accounts,
        ['display_order', 'updated_at'],
    )
    return list_accounts(
        profile_id=profile_id,
        year=year,
        month=month,
        include_archived=include_archived,
    ).items
