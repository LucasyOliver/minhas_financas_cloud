from __future__ import annotations

import json
import sqlite3
from contextlib import closing
from datetime import date, datetime
from datetime import timezone as dt_timezone
from decimal import Decimal
from pathlib import Path
from typing import Any
from urllib.parse import quote

from core.exceptions import DomainError
from django.core.management.color import no_style
from django.db import connection, models, transaction
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime

from apps.accounts.models import Account
from apps.budgets.models import (
    Budget,
    BudgetCard,
    BudgetLimitHistory,
    BudgetTag,
)
from apps.cards.models import CardInvoice, CreditCard, InvoicePayment
from apps.categories.models import Category, Tag
from apps.goals.models import Goal, GoalContribution
from apps.loans.models import Loan, LoanPayment
from apps.notes.models import FinancialNote
from apps.profiles.models import Profile
from apps.reports.models import SavedFilter
from apps.transactions.models import (
    RecurrenceException,
    RecurrenceRule,
    Transaction,
    TransactionTag,
)

PORTABLE_FORMAT = 'portable_json'
PORTABLE_SCHEMA_VERSION = 1
_INSERT_BATCH_SIZE = 500

# Topological order respecting all FK dependencies.
DOMAIN_MODELS: tuple[type[models.Model], ...] = (
    Profile,
    Account,
    Category,
    Tag,
    CreditCard,
    CardInvoice,
    RecurrenceRule,
    RecurrenceException,
    Transaction,
    TransactionTag,
    InvoicePayment,
    Budget,
    BudgetLimitHistory,
    BudgetTag,
    BudgetCard,
    Goal,
    GoalContribution,
    Loan,
    LoanPayment,
    FinancialNote,
    SavedFilter,
)

DOMAIN_TABLE_NAMES: tuple[str, ...] = tuple(
    model._meta.db_table for model in DOMAIN_MODELS
)
DOMAIN_MODELS_BY_TABLE: dict[str, type[models.Model]] = {
    model._meta.db_table: model for model in DOMAIN_MODELS
}


def _concrete_fields(model: type[models.Model]) -> list[models.Field]:
    return [
        field
        for field in model._meta.local_concrete_fields
        if not getattr(field, 'generated', False)
    ]


def _serialize_field_value(field: models.Field, value: Any) -> Any:
    if value is None:
        return None
    if isinstance(field, models.JSONField):
        if isinstance(value, str):
            try:
                return json.loads(value)
            except json.JSONDecodeError:
                return field.get_default() if field.has_default() else {}
        return value
    if isinstance(field, models.BooleanField):
        if isinstance(value, bool):
            return value
        if isinstance(value, (int, float)):
            return bool(value)
        if isinstance(value, str):
            return value.strip().lower() in {'1', 'true', 't', 'yes'}
        return bool(value)
    if isinstance(field, models.DateTimeField):
        if isinstance(value, datetime):
            dt = (
                value.replace(tzinfo=dt_timezone.utc)
                if value.tzinfo is None
                else value.astimezone(dt_timezone.utc)
            )
            return dt.isoformat()
        if isinstance(value, str):
            parsed = parse_datetime(value.strip())
            if parsed is not None:
                dt = (
                    parsed.replace(tzinfo=dt_timezone.utc)
                    if parsed.tzinfo is None
                    else parsed.astimezone(dt_timezone.utc)
                )
                return dt.isoformat()
            return value
        return str(value)
    if isinstance(field, models.DateField):
        if isinstance(value, datetime):
            return value.date().isoformat()
        if isinstance(value, date):
            return value.isoformat()
        if isinstance(value, str):
            raw = value.strip()
            parsed_d = parse_date(raw[:10])
            return parsed_d.isoformat() if parsed_d is not None else raw
        return str(value)
    if isinstance(field, (models.IntegerField, models.AutoField)):
        return int(value)
    if isinstance(field, models.ForeignKey):
        return int(value)
    if isinstance(value, Decimal):
        return str(value)
    return value


def _deserialize_field_value(field: models.Field, value: Any) -> Any:
    if value is None:
        if field.null:
            return None
        if isinstance(field, models.DateTimeField):
            return timezone.now()
        if field.has_default():
            default = field.get_default()
            return default
        if isinstance(field, models.BooleanField):
            return False
        if isinstance(field, (models.CharField, models.TextField)):
            return ''
        return None

    if isinstance(field, models.JSONField):
        if isinstance(value, str):
            try:
                return json.loads(value)
            except json.JSONDecodeError as exc:
                raise DomainError(
                    detail=(
                        f'JSON inválido no campo {field.column}: {value!r}.'
                    ),
                    code='INVALID_BACKUP_ARCHIVE',
                    status_code=400,
                ) from exc
        return value

    if isinstance(field, models.BooleanField):
        if isinstance(value, bool):
            return value
        if isinstance(value, (int, float)):
            return bool(value)
        if isinstance(value, str):
            return value.strip().lower() in {'1', 'true', 't', 'yes'}
        return bool(value)

    if isinstance(field, models.DateTimeField):
        if isinstance(value, datetime):
            if value.tzinfo is None:
                return value.replace(tzinfo=dt_timezone.utc)
            return value.astimezone(dt_timezone.utc)
        if isinstance(value, str):
            parsed = parse_datetime(value.strip())
            if parsed is None:
                raise DomainError(
                    detail=(
                        f'Data/hora inválida no campo {field.column}: '
                        f'{value!r}.'
                    ),
                    code='INVALID_BACKUP_ARCHIVE',
                    status_code=400,
                )
            if parsed.tzinfo is None:
                return parsed.replace(tzinfo=dt_timezone.utc)
            return parsed.astimezone(dt_timezone.utc)
        raise DomainError(
            detail=f'Valor inválido para campo de data/hora {field.column}.',
            code='INVALID_BACKUP_ARCHIVE',
            status_code=400,
        )

    if isinstance(field, models.DateField):
        if isinstance(value, datetime):
            return value.date()
        if isinstance(value, date):
            return value
        if isinstance(value, str):
            parsed_d = parse_date(value.strip()[:10])
            if parsed_d is None:
                raise DomainError(
                    detail=(
                        f'Data inválida no campo {field.column}: {value!r}.'
                    ),
                    code='INVALID_BACKUP_ARCHIVE',
                    status_code=400,
                )
            return parsed_d
        raise DomainError(
            detail=f'Valor inválido para campo de data {field.column}.',
            code='INVALID_BACKUP_ARCHIVE',
            status_code=400,
        )

    if isinstance(
        field,
        (models.IntegerField, models.AutoField, models.ForeignKey),
    ):
        return int(value)

    if isinstance(field, models.DecimalField):
        return Decimal(str(value))

    if isinstance(field, (models.CharField, models.TextField)):
        return str(value)

    return value


def export_portable_json_payload() -> dict[str, Any]:
    tables: dict[str, list[dict[str, Any]]] = {}

    for model in DOMAIN_MODELS:
        table_name = model._meta.db_table
        fields = _concrete_fields(model)
        qs = model._base_manager.all()

        if model is Category:
            roots = list(qs.filter(parent_id__isnull=True).order_by('id'))
            children = list(qs.filter(parent_id__isnull=False).order_by('id'))
            objects = [*roots, *children]
        else:
            objects = list(qs.order_by('id'))

        rows: list[dict[str, Any]] = []
        for obj in objects:
            row = {
                field.column: _serialize_field_value(
                    field,
                    getattr(obj, field.attname),
                )
                for field in fields
            }
            rows.append(row)
        tables[table_name] = rows

    return {
        'format': PORTABLE_FORMAT,
        'schema_version': PORTABLE_SCHEMA_VERSION,
        'exported_at': datetime.now(dt_timezone.utc).isoformat(),
        'tables': tables,
    }


def extract_sqlite_to_portable_payload(sqlite_path: Path) -> dict[str, Any]:
    resolved = sqlite_path.resolve()
    if not resolved.is_file():
        raise DomainError(
            detail='Arquivo db.sqlite3 não encontrado para importação.',
            code='INVALID_BACKUP_ARCHIVE',
            status_code=400,
        )

    uri = f'file:{quote(resolved.as_posix())}?mode=ro'
    try:
        with closing(sqlite3.connect(uri, uri=True)) as conn:
            conn.row_factory = sqlite3.Row
            existing_tables = {
                str(row[0])
                for row in conn.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'table';"
                ).fetchall()
            }

            if not existing_tables.intersection(DOMAIN_TABLE_NAMES):
                raise DomainError(
                    detail=(
                        'O banco SQLite enviado não contém tabelas do '
                        'Minhas Finanças.'
                    ),
                    code='INVALID_BACKUP_ARCHIVE',
                    status_code=400,
                )

            tables: dict[str, list[dict[str, Any]]] = {}
            for model in DOMAIN_MODELS:
                table_name = model._meta.db_table
                if table_name not in existing_tables:
                    tables[table_name] = []
                    continue

                fields = _concrete_fields(model)
                fields_by_col = {field.column: field for field in fields}

                table_info_rows = conn.execute(
                    f'PRAGMA table_info("{table_name}");'
                ).fetchall()
                sqlite_cols = [str(info['name']) for info in table_info_rows]
                selected_cols = [
                    col for col in sqlite_cols if col in fields_by_col
                ]

                if not selected_cols:
                    tables[table_name] = []
                    continue

                quoted_cols = ', '.join(f'"{col}"' for col in selected_cols)
                if model is Category and 'parent_id' in selected_cols:
                    order_clause = (
                        'ORDER BY CASE WHEN "parent_id" IS NULL '
                        'THEN 0 ELSE 1 END, "id" ASC'
                    )
                else:
                    order_clause = 'ORDER BY "id" ASC'

                cursor = conn.execute(
                    f'SELECT {quoted_cols} FROM "{table_name}" {order_clause};'
                )
                rows: list[dict[str, Any]] = []
                missing_fields = [
                    field
                    for field in fields
                    if field.column not in selected_cols
                ]
                for db_row in cursor.fetchall():
                    item: dict[str, Any] = {}
                    for col in selected_cols:
                        field = fields_by_col[col]
                        item[col] = _serialize_field_value(field, db_row[col])
                    for field in missing_fields:
                        default_val = (
                            field.get_default()
                            if field.has_default()
                            else None
                        )
                        item[field.column] = _serialize_field_value(
                            field,
                            default_val,
                        )
                    rows.append(item)
                tables[table_name] = rows
    except DomainError:
        raise
    except sqlite3.DatabaseError as exc:
        raise DomainError(
            detail=(
                'Não foi possível ler os dados do banco SQLite para '
                'importação.'
            ),
            code='CORRUPT_DATABASE',
            status_code=400,
        ) from exc

    return {
        'format': PORTABLE_FORMAT,
        'schema_version': PORTABLE_SCHEMA_VERSION,
        'exported_at': datetime.now(dt_timezone.utc).isoformat(),
        'tables': tables,
    }


def validate_portable_payload(payload: Any) -> dict[str, list[dict[str, Any]]]:
    if not isinstance(payload, dict):
        raise DomainError(
            detail='Conteúdo do backup portátil inválido.',
            code='INVALID_BACKUP_ARCHIVE',
            status_code=400,
        )

    fmt = payload.get('format')
    if fmt is not None and fmt != PORTABLE_FORMAT:
        raise DomainError(
            detail=f'Formato de backup portátil não suportado: {fmt}.',
            code='INVALID_BACKUP_ARCHIVE',
            status_code=400,
        )

    tables = payload.get('tables')
    if not isinstance(tables, dict):
        raise DomainError(
            detail='O backup portátil não possui a seção "tables" válida.',
            code='INVALID_BACKUP_ARCHIVE',
            status_code=400,
        )

    normalized: dict[str, list[dict[str, Any]]] = {}
    for table_name in DOMAIN_TABLE_NAMES:
        raw_rows = tables.get(table_name, [])
        if raw_rows is None:
            raw_rows = []
        if not isinstance(raw_rows, list) or not all(
            isinstance(item, dict) for item in raw_rows
        ):
            raise DomainError(
                detail=(
                    f'Dados inválidos para a tabela "{table_name}" no backup.'
                ),
                code='INVALID_BACKUP_ARCHIVE',
                status_code=400,
            )
        normalized[table_name] = raw_rows

    return normalized


def _build_model_instance(
    model: type[models.Model],
    fields: list[models.Field],
    row: dict[str, Any],
) -> models.Model:
    obj = model()
    for field in fields:
        if field.column in row:
            raw_val = row[field.column]
        elif field.name in row:
            raw_val = row[field.name]
        else:
            raw_val = None
        converted = _deserialize_field_value(field, raw_val)
        setattr(obj, field.attname, converted)
    return obj


def _insert_in_batches(
    model: type[models.Model],
    fields: list[models.Field],
    instances: list[models.Model],
) -> None:
    if not instances:
        return
    for offset in range(0, len(instances), _INSERT_BATCH_SIZE):
        batch = instances[offset : offset + _INSERT_BATCH_SIZE]
        model._base_manager._insert(batch, fields=fields, raw=True)


def _clear_domain_tables() -> None:
    for model in reversed(DOMAIN_MODELS):
        if model is Category:
            # Delete subcategories first to respect self-FK PROTECT.
            Category._base_manager.filter(parent_id__isnull=False).delete()
            Category._base_manager.all().delete()
        else:
            model._base_manager.all().delete()


def _reset_postgres_sequences() -> None:
    if connection.vendor != 'postgresql':
        return
    sql_statements = connection.ops.sequence_reset_sql(
        no_style(),
        list(DOMAIN_MODELS),
    )
    if not sql_statements:
        return
    with connection.cursor() as cursor:
        for statement in sql_statements:
            cursor.execute(statement)


def load_portable_payload_into_db(payload: dict[str, Any]) -> dict[str, int]:
    tables = validate_portable_payload(payload)
    counts: dict[str, int] = {}

    with transaction.atomic():
        _clear_domain_tables()

        for model in DOMAIN_MODELS:
            table_name = model._meta.db_table
            rows = tables.get(table_name, [])
            fields = _concrete_fields(model)

            if not rows:
                counts[table_name] = 0
                continue

            if model is Category:
                root_rows = sorted(
                    (r for r in rows if r.get('parent_id') is None),
                    key=lambda r: int(r.get('id') or 0),
                )
                child_rows = sorted(
                    (r for r in rows if r.get('parent_id') is not None),
                    key=lambda r: int(r.get('id') or 0),
                )
                root_instances = [
                    _build_model_instance(model, fields, row)
                    for row in root_rows
                ]
                child_instances = [
                    _build_model_instance(model, fields, row)
                    for row in child_rows
                ]
                _insert_in_batches(model, fields, root_instances)
                _insert_in_batches(model, fields, child_instances)
                counts[table_name] = len(root_instances) + len(child_instances)
            else:
                instances = [
                    _build_model_instance(model, fields, row) for row in rows
                ]
                _insert_in_batches(model, fields, instances)
                counts[table_name] = len(instances)

        _reset_postgres_sequences()

    return counts
