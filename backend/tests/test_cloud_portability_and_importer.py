from __future__ import annotations

import hashlib
import io
import json
import sqlite3
import zipfile
from contextlib import closing
from datetime import date, datetime
from datetime import timezone as dt_timezone
from io import StringIO
from pathlib import Path
from typing import Any

import pytest
from apps.accounts.models import Account, AccountType
from apps.backups import cloud_storage, importer
from apps.backups import services as backup_services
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
from apps.cards.models import (
    CardBrand,
    CardInvoice,
    ClosingMode,
    CreditCard,
    InvoicePayment,
    InvoiceStatus,
)
from apps.categories.models import Category, CategoryType, Tag
from apps.goals.models import Goal, GoalContribution, GoalStatus
from apps.loans.models import Loan, LoanDirection, LoanPayment, LoanStatus
from apps.notes.models import FinancialNote
from apps.profiles.models import Profile
from apps.reports.models import SavedFilter, SavedFilterReportType
from apps.transactions import attachments as tx_attachments
from apps.transactions.models import (
    RecurrenceException,
    RecurrenceFrequency,
    RecurrenceKind,
    RecurrenceRule,
    RecurrenceRuleTransactionType,
    RecurrenceType,
    Transaction,
    TransactionTag,
    TransactionType,
)
from core.exceptions import DomainError
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import connection
from django.test import Client
from google.api_core.exceptions import NotFound

User = get_user_model()


class _FakeGCSBlob:
    def __init__(self, store: dict[str, dict[str, Any]], name: str) -> None:
        self._store = store
        self.name = name

    @property
    def size(self) -> int:
        entry = self._store.get(self.name)
        return len(entry['data']) if entry is not None else 0

    @property
    def updated(self) -> datetime | None:
        entry = self._store.get(self.name)
        return entry['updated'] if entry is not None else None

    @property
    def content_type(self) -> str | None:
        entry = self._store.get(self.name)
        return entry['content_type'] if entry is not None else None

    def upload_from_string(
        self,
        data: bytes | str,
        content_type: str = 'application/octet-stream',
    ) -> None:
        raw = data.encode('utf-8') if isinstance(data, str) else bytes(data)
        self._store[self.name] = {
            'data': raw,
            'content_type': content_type,
            'updated': datetime.now(dt_timezone.utc),
        }

    def download_as_bytes(self) -> bytes:
        entry = self._store.get(self.name)
        if entry is None:
            raise NotFound(self.name)
        return bytes(entry['data'])

    def delete(self) -> None:
        if self.name not in self._store:
            raise NotFound(self.name)
        del self._store[self.name]

    def exists(self) -> bool:
        return self.name in self._store


class _FakeGCSBucket:
    def __init__(self, store: dict[str, dict[str, Any]]) -> None:
        self._store = store

    def blob(self, name: str) -> _FakeGCSBlob:
        return _FakeGCSBlob(self._store, name)

    def list_blobs(self, prefix: str | None = None) -> list[_FakeGCSBlob]:
        names = sorted(self._store.keys())
        if prefix:
            names = [n for n in names if n.startswith(prefix)]
        return [_FakeGCSBlob(self._store, n) for n in names]


class _FakeGCSClientFactory:
    def __init__(self) -> None:
        self.buckets: dict[str, dict[str, dict[str, Any]]] = {}

    def __call__(self):
        factory = self

        class _Client:
            def bucket(self, name: str) -> _FakeGCSBucket:
                store = factory.buckets.setdefault(name, {})
                return _FakeGCSBucket(store)

        return _Client()


@pytest.fixture
def fake_gcs(
    settings,
    monkeypatch: pytest.MonkeyPatch,
) -> dict[str, dict[str, Any]]:
    factory = _FakeGCSClientFactory()
    monkeypatch.setattr(cloud_storage.storage, 'Client', factory)
    monkeypatch.setattr(cloud_storage, '_CACHED_CLIENT', None)
    monkeypatch.setattr(cloud_storage, '_CACHED_CLIENT_CLS', None)
    settings.GCS_BUCKET_NAME = 'mf-unit-test-bucket'
    return factory.buckets.setdefault('mf-unit-test-bucket', {})


def _populate_complete_domain_dataset() -> dict[str, Any]:
    """Creates records across all 21 domain models with FK relations."""
    profile = Profile.objects.create(
        name='Perfil Portabilidade',
        icon='briefcase',
        color='#0EA5E9',
        is_default=False,
        is_archived=False,
    )
    checking = Account.objects.create(
        profile=profile,
        name='Conta Corrente Principal',
        account_type=AccountType.CHECKING,
        initial_balance_cents=350000,
    )
    savings = Account.objects.create(
        profile=profile,
        name='Reserva Emergencia',
        account_type=AccountType.SAVINGS,
        initial_balance_cents=1200000,
    )

    root_cat = Category.objects.create(
        profile=profile,
        name='Moradia Cloud',
        type=CategoryType.EXPENSE,
        icon='home',
        color='#EF4444',
    )
    sub_cat = Category.objects.create(
        profile=profile,
        parent=root_cat,
        name='Condominio Cloud',
        type=CategoryType.EXPENSE,
        icon='building',
        color='#F97316',
    )
    tag = Tag.objects.create(
        profile=profile,
        name='Essencial',
        color='#10B981',
    )

    card = CreditCard.objects.create(
        profile=profile,
        default_payment_account=checking,
        name='Nubank Ultravioleta',
        brand=CardBrand.MASTERCARD,
        credit_limit_cents=1500000,
        closing_mode=ClosingMode.DAYS_BEFORE_DUE,
        closing_days_before_due=7,
        due_day=15,
    )
    invoice = CardInvoice.objects.create(
        credit_card=card,
        reference_year=2026,
        reference_month=6,
        closing_date=date(2026, 6, 8),
        due_date=date(2026, 6, 15),
        status=InvoiceStatus.PAID,
        closed_at=datetime(2026, 6, 8, 12, 0, tzinfo=dt_timezone.utc),
        paid_at=datetime(2026, 6, 14, 15, 30, tzinfo=dt_timezone.utc),
    )

    rec_rule = RecurrenceRule.objects.create(
        profile=profile,
        kind=RecurrenceKind.FIXED,
        transaction_type=RecurrenceRuleTransactionType.EXPENSE,
        description='Condominio Mensal',
        amount_cents=85000,
        account=checking,
        category=sub_cat,
        frequency=RecurrenceFrequency.MONTHLY,
        interval_count=1,
        day_of_month=10,
        start_date=date(2026, 1, 10),
    )
    rec_exc = RecurrenceException.objects.create(
        recurrence_rule=rec_rule,
        occurrence_date=date(2026, 5, 10),
        reason='deleted_occurrence',
    )

    tx_recurring = Transaction.objects.create(
        profile=profile,
        type=TransactionType.EXPENSE,
        description='Condominio Mensal',
        amount_cents=85000,
        date_transaction=date(2026, 6, 10),
        date_due=date(2026, 6, 10),
        date_effective=date(2026, 6, 10),
        is_effective=True,
        account=checking,
        category=sub_cat,
        recurrence_type=RecurrenceType.FIXED,
        recurrence_rule=rec_rule,
        occurrence_date=date(2026, 6, 10),
        attachment_path=f'{profile.id}/2026/06/condominio.pdf',
    )
    tx_card = Transaction.objects.create(
        profile=profile,
        type=TransactionType.EXPENSE,
        description='Supermercado Cartao',
        amount_cents=42000,
        date_transaction=date(2026, 6, 3),
        date_due=date(2026, 6, 15),
        is_effective=False,
        credit_card=card,
        invoice=invoice,
        category=root_cat,
    )
    tx_invoice_pay = Transaction.objects.create(
        profile=profile,
        type=TransactionType.INVOICE_PAYMENT,
        description='Pagamento Fatura Jun/2026',
        amount_cents=42000,
        date_transaction=date(2026, 6, 14),
        date_due=date(2026, 6, 15),
        date_effective=date(2026, 6, 14),
        is_effective=True,
        account=checking,
        invoice=invoice,
    )
    tx_tag = TransactionTag.objects.create(transaction=tx_recurring, tag=tag)
    inv_payment = InvoicePayment.objects.create(
        invoice=invoice,
        account=checking,
        transaction=tx_invoice_pay,
        amount_cents=42000,
        payment_date=date(2026, 6, 14),
        notes='Pago em dia',
    )

    budget = Budget.objects.create(
        profile=profile,
        name='Teto Moradia',
        budget_type=BudgetType.EXPENSE,
        scope=BudgetScope.CATEGORY,
        category=root_cat,
        period_type=BudgetPeriodType.MONTHLY,
        start_month='2026-01',
        date_reference=BudgetDateReference.DUE,
        alert_threshold_percent=85,
        include_in_forecast=True,
    )
    budget_limit = BudgetLimitHistory.objects.create(
        budget=budget,
        effective_from_month='2026-01',
        limit_cents=200000,
    )
    budget_tag = BudgetTag.objects.create(budget=budget, tag=tag)
    budget_card = BudgetCard.objects.create(budget=budget, credit_card=card)

    goal = Goal.objects.create(
        profile=profile,
        linked_account=savings,
        name='Reserva Viagem',
        icon='plane',
        color='#DF9A26',
        target_cents=500000,
        initial_cents=100000,
        target_date=date(2027, 6, 1),
        status=GoalStatus.ACTIVE,
        notes='Férias internacionais',
    )
    goal_contribution = GoalContribution.objects.create(
        goal=goal,
        amount_cents=50000,
        contribution_date=date(2026, 6, 15),
        transaction=tx_recurring,
        notes='Aporte junho',
    )

    loan = Loan.objects.create(
        profile=profile,
        direction=LoanDirection.LENT,
        counterparty_name='Carlos Portabilidade',
        description='Empréstimo emergencial',
        principal_cents=200000,
        interest_rate_bps=150,
        total_expected_cents=203000,
        start_date=date(2026, 6, 1),
        due_date=date(2026, 12, 1),
        installments_count=2,
        status=LoanStatus.OPEN,
        notes='Parcelado em 2x',
    )
    loan_payment = LoanPayment.objects.create(
        loan=loan,
        amount_cents=100000,
        payment_date=date(2026, 6, 20),
        transaction=tx_recurring,
        notes='Primeira parcela recebida',
    )

    financial_note = FinancialNote.objects.create(
        profile=profile,
        title='Lembrete Portabilidade',
        content='Conferir extrato bancário mensal.',
        color='#10B981',
        is_pinned=True,
        reminder_date=date(2026, 7, 10),
        is_archived=False,
    )

    saved_filter = SavedFilter.objects.create(
        profile=profile,
        name='Despesas Essenciais',
        report_type=SavedFilterReportType.EXPENSE,
        filter_config_json=json.dumps({'tag_ids': [tag.id]}),
        is_favorite=True,
    )

    return {
        'profile': profile,
        'checking': checking,
        'savings': savings,
        'root_cat': root_cat,
        'sub_cat': sub_cat,
        'tag': tag,
        'card': card,
        'invoice': invoice,
        'rec_rule': rec_rule,
        'rec_exc': rec_exc,
        'tx_recurring': tx_recurring,
        'tx_card': tx_card,
        'tx_invoice_pay': tx_invoice_pay,
        'tx_tag': tx_tag,
        'inv_payment': inv_payment,
        'budget': budget,
        'budget_limit': budget_limit,
        'budget_tag': budget_tag,
        'budget_card': budget_card,
        'goal': goal,
        'goal_contribution': goal_contribution,
        'loan': loan,
        'loan_payment': loan_payment,
        'financial_note': financial_note,
        'saved_filter': saved_filter,
    }


def _create_desktop_sqlite_zip(
    dest_zip: Path,
    attachments: dict[str, bytes] | None = None,
) -> Path:
    """Snapshots the current SQLite DB into a Desktop-format .zip archive."""
    db_file = dest_zip.parent / f'{dest_zip.stem}_source.sqlite3'
    backup_services._snapshot_database_to_file(db_file)
    db_bytes = db_file.read_bytes()
    db_sha = hashlib.sha256(db_bytes).hexdigest()

    manifest = {
        'app_version': '0.1.0',
        'created_at': datetime.now(dt_timezone.utc).isoformat(),
        'device_name': 'Desktop-Linux',
        'db_sha256': db_sha,
        'db_size_bytes': len(db_bytes),
        'attachments_count': len(attachments or {}),
    }

    with zipfile.ZipFile(
        dest_zip,
        mode='w',
        compression=zipfile.ZIP_DEFLATED,
    ) as zf:
        zf.writestr('manifest.json', json.dumps(manifest, indent=2))
        zf.writestr('db.sqlite3', db_bytes)
        for rel_path, content in (attachments or {}).items():
            zf.writestr(f'attachments/{rel_path}', content)

    db_file.unlink(missing_ok=True)
    return dest_zip


@pytest.mark.django_db
def test_portable_json_roundtrip_preserves_ids_protect_and_auth_user(
    test_user,
) -> None:
    dataset = _populate_complete_domain_dataset()
    original_password_hash = test_user.password

    payload = importer.export_portable_json_payload()
    assert payload['format'] == importer.PORTABLE_FORMAT
    assert payload['schema_version'] == importer.PORTABLE_SCHEMA_VERSION

    # Ensure every domain table is exported
    for table_name in importer.DOMAIN_TABLE_NAMES:
        assert table_name in payload['tables']
        assert len(payload['tables'][table_name]) >= 1

    # Add extra noise data that must disappear on restore
    extra_profile = Profile.objects.create(
        name='Perfil Temporario',
        icon='trash',
        color='#111827',
        is_default=False,
        is_archived=False,
    )
    assert Profile.objects.filter(id=extra_profile.id).exists()

    # Load portable payload back into DB (respecting PROTECT FKs in reverse)
    counts = importer.load_portable_payload_into_db(payload)
    for table_name in importer.DOMAIN_TABLE_NAMES:
        assert counts[table_name] == len(payload['tables'][table_name])

    # Extra profile gone, original IDs and relationships preserved
    assert not Profile.objects.filter(id=extra_profile.id).exists()

    reloaded_profile = Profile.objects.get(id=dataset['profile'].id)
    assert reloaded_profile.name == 'Perfil Portabilidade'

    reloaded_sub = Category.objects.get(id=dataset['sub_cat'].id)
    assert reloaded_sub.parent_id == dataset['root_cat'].id

    reloaded_tx = Transaction.objects.get(id=dataset['tx_recurring'].id)
    assert reloaded_tx.recurrence_rule_id == dataset['rec_rule'].id
    assert list(reloaded_tx.tags.values_list('id', flat=True)) == [
        dataset['tag'].id
    ]

    reloaded_exc = RecurrenceException.objects.get(id=dataset['rec_exc'].id)
    assert reloaded_exc.recurrence_rule_id == dataset['rec_rule'].id

    reloaded_pay = InvoicePayment.objects.get(id=dataset['inv_payment'].id)
    assert reloaded_pay.invoice_id == dataset['invoice'].id
    assert reloaded_pay.transaction_id == dataset['tx_invoice_pay'].id

    reloaded_budget = Budget.objects.get(id=dataset['budget'].id)
    assert list(reloaded_budget.tags.values_list('id', flat=True)) == [
        dataset['tag'].id
    ]
    assert list(reloaded_budget.credit_cards.values_list('id', flat=True)) == [
        dataset['card'].id
    ]
    assert (
        BudgetLimitHistory.objects.get(
            id=dataset['budget_limit'].id
        ).limit_cents
        == 200000
    )

    reloaded_filter = SavedFilter.objects.get(id=dataset['saved_filter'].id)
    assert reloaded_filter.name == 'Despesas Essenciais'
    assert reloaded_filter.is_favorite is True

    reloaded_goal = Goal.objects.get(id=dataset['goal'].id)
    assert reloaded_goal.name == 'Reserva Viagem'
    assert reloaded_goal.linked_account_id == dataset['savings'].id
    reloaded_contrib = GoalContribution.objects.get(
        id=dataset['goal_contribution'].id
    )
    assert reloaded_contrib.goal_id == dataset['goal'].id
    assert reloaded_contrib.transaction_id == dataset['tx_recurring'].id
    assert reloaded_contrib.amount_cents == 50000

    reloaded_loan = Loan.objects.get(id=dataset['loan'].id)
    assert reloaded_loan.counterparty_name == 'Carlos Portabilidade'
    assert reloaded_loan.interest_rate_bps == 150
    assert reloaded_loan.total_expected_cents == 203000
    reloaded_loan_payment = LoanPayment.objects.get(
        id=dataset['loan_payment'].id
    )
    assert reloaded_loan_payment.loan_id == dataset['loan'].id
    assert reloaded_loan_payment.transaction_id == dataset['tx_recurring'].id
    assert reloaded_loan_payment.amount_cents == 100000

    reloaded_note = FinancialNote.objects.get(id=dataset['financial_note'].id)
    assert reloaded_note.title == 'Lembrete Portabilidade'
    assert reloaded_note.is_pinned is True
    assert reloaded_note.reminder_date == date(2026, 7, 10)

    # Compatibilidade com backups legados sem tabelas loans/loan_payments/notes
    legacy_payload = {
        'format': payload['format'],
        'schema_version': payload['schema_version'],
        'exported_at': payload['exported_at'],
        'tables': {
            k: v
            for k, v in payload['tables'].items()
            if k not in {'loans', 'loan_payments', 'financial_notes'}
        },
    }
    legacy_counts = importer.load_portable_payload_into_db(legacy_payload)
    assert legacy_counts['loans'] == 0
    assert legacy_counts['loan_payments'] == 0
    assert legacy_counts['financial_notes'] == 0
    assert Loan.objects.count() == 0
    assert LoanPayment.objects.count() == 0
    assert FinancialNote.objects.count() == 0

    # auth_user table MUST remain untouched!
    persisted_user = User.objects.get(id=test_user.id)
    assert persisted_user.username == test_user.username
    assert persisted_user.password == original_password_hash


@pytest.mark.django_db
def test_validate_portable_payload_rejects_malformed_inputs() -> None:
    for invalid in (
        'not-a-dict',
        {'format': 'wrong_format', 'tables': {}},
        {'format': 'portable_json', 'tables': 'not-a-dict'},
        {'format': 'portable_json', 'tables': {'profiles': 'not-a-list'}},
        {'format': 'portable_json', 'tables': {'profiles': ['not-a-dict']}},
    ):
        with pytest.raises(DomainError) as exc_info:
            importer.validate_portable_payload(invalid)
        assert exc_info.value.code == 'INVALID_BACKUP_ARCHIVE'


@pytest.mark.django_db
def test_desktop_sqlite_importer_cli_and_simulated_postgres_restore(
    settings,
    tmp_path: Path,
    test_user,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    backups_dir = tmp_path / 'backups'
    attachments_dir = tmp_path / 'attachments'
    backups_dir.mkdir(parents=True, exist_ok=True)
    attachments_dir.mkdir(parents=True, exist_ok=True)
    settings.BACKUPS_DIR = backups_dir
    settings.ATTACHMENTS_DIR = attachments_dir

    dataset = _populate_complete_domain_dataset()
    att_rel = f'{dataset["profile"].id}/2026/06/condominio.pdf'
    att_bytes = b'%PDF-1.4\nDESKTOP-COMPROVANTE-CLOUD-IMPORT'

    desktop_zip = _create_desktop_sqlite_zip(
        tmp_path / 'desktop_backup.zip',
        attachments={att_rel: att_bytes},
    )

    # 1. Direct extract_sqlite_to_portable_payload validation
    with zipfile.ZipFile(desktop_zip, 'r') as zf:
        raw_sqlite = tmp_path / 'extracted.sqlite3'
        raw_sqlite.write_bytes(zf.read('db.sqlite3'))

    extracted_payload = importer.extract_sqlite_to_portable_payload(raw_sqlite)
    assert extracted_payload['format'] == importer.PORTABLE_FORMAT
    assert len(extracted_payload['tables']['profiles']) >= 2
    assert len(extracted_payload['tables']['transactions']) == 3

    # Verify invalid SQLite files are rejected cleanly
    with pytest.raises(DomainError) as missing_exc:
        importer.extract_sqlite_to_portable_payload(tmp_path / 'nope.sqlite3')
    assert missing_exc.value.code == 'INVALID_BACKUP_ARCHIVE'

    empty_db = tmp_path / 'empty.sqlite3'
    with closing(sqlite3.connect(str(empty_db))) as conn:
        conn.execute('CREATE TABLE unrelated (id INTEGER PRIMARY KEY);')
        conn.commit()
    with pytest.raises(DomainError) as empty_exc:
        importer.extract_sqlite_to_portable_payload(empty_db)
    assert empty_exc.value.code == 'INVALID_BACKUP_ARCHIVE'

    # 2. Simulate PostgreSQL branch on restore_backup_from_zip_path + CLI
    # Mutate DB before restore so we prove data actually gets restored.
    Profile.objects.create(
        name='Perfil Antes Import',
        icon='x',
        color='#000000',
        is_default=False,
        is_archived=False,
    )
    stale_file = attachments_dir / 'stale.txt'
    stale_file.write_bytes(b'old')

    reset_called: list[bool] = []
    monkeypatch.setattr(backup_services, '_is_sqlite_db', lambda: False)
    monkeypatch.setattr(
        importer,
        '_reset_postgres_sequences',
        lambda: reset_called.append(True),
    )

    stdout = StringIO()
    call_command('import_desktop_backup', str(desktop_zip), stdout=stdout)
    output_text = stdout.getvalue()
    assert 'Backup importado com sucesso (formato: sqlite).' in output_text
    assert 'Anexos restaurados: 1' in output_text
    assert len(reset_called) == 1

    # Verify DB state + attachments + auth_user preservation
    assert not Profile.objects.filter(name='Perfil Antes Import').exists()
    assert Profile.objects.filter(id=dataset['profile'].id).exists()
    assert Transaction.objects.filter(id=dataset['tx_recurring'].id).exists()
    assert (attachments_dir / att_rel).read_bytes() == att_bytes
    assert not stale_file.exists()
    assert User.objects.filter(id=test_user.id).exists()

    # Safety backup created under non-SQLite mode must be portable_json format
    safety_zips = list(backups_dir.glob('pre_restore_*.zip'))
    assert len(safety_zips) == 1
    with zipfile.ZipFile(safety_zips[0], 'r') as zf:
        names = set(zf.namelist())
        assert 'manifest.json' in names
        assert 'data.json' in names
        assert 'db.sqlite3' not in names
        manifest = json.loads(zf.read('manifest.json').decode('utf-8'))
        assert manifest['format'] == importer.PORTABLE_FORMAT

    # 3. Restore from that portable_json backup .zip as well
    portable_restore = backup_services.restore_backup_from_zip_path(
        safety_zips[0]
    )
    assert portable_restore.status == 'restored'
    assert portable_restore.source_format == 'portable_json'
    assert portable_restore.imported_records is not None
    assert Profile.objects.filter(name='Perfil Antes Import').exists()

    # 4. CLI error when file does not exist
    with pytest.raises(CommandError):
        call_command(
            'import_desktop_backup',
            str(tmp_path / 'missing_backup.zip'),
        )


@pytest.mark.django_db
def test_gcs_cloud_storage_and_attachments_and_backups_layer(
    fake_gcs: dict[str, dict[str, Any]],
    default_profile: Profile,
) -> None:
    assert cloud_storage.is_gcs_enabled() is True
    assert cloud_storage.get_gcs_bucket_name() == 'mf-unit-test-bucket'

    # 1. Direct cloud_storage CRUD & path validation
    cloud_storage.upload_bytes(
        'attachments/demo/hello.txt',
        b'hello-gcs',
        content_type='text/plain',
    )
    assert cloud_storage.blob_exists('attachments/demo/hello.txt') is True
    raw, ctype = cloud_storage.download_bytes('attachments/demo/hello.txt')
    assert raw == b'hello-gcs'
    assert ctype == 'text/plain'

    listed = cloud_storage.list_blobs('attachments/')
    assert len(listed) == 1
    assert listed[0].name == 'attachments/demo/hello.txt'
    assert listed[0].size == len(b'hello-gcs')

    assert cloud_storage.delete_blob('attachments/demo/hello.txt') is True
    assert cloud_storage.delete_blob('attachments/demo/hello.txt') is False

    with pytest.raises(FileNotFoundError):
        cloud_storage.download_bytes('attachments/demo/missing.txt')

    with pytest.raises(ValueError):
        cloud_storage.upload_bytes('../escape.txt', b'x')

    # 2. Transaction attachments module backed by GCS
    png_bytes = b'\x89PNG\r\n\x1a\nGCS-RECEIPT-DATA'
    upload = SimpleUploadedFile(
        'recibo_luz.png',
        png_bytes,
        content_type='image/png',
    )
    rel_path = tx_attachments.save_attachment(
        default_profile.id,
        upload,
        ref_date=date(2026, 6, 10),
    )
    assert f'attachments/{rel_path}' in fake_gcs

    response = tx_attachments.build_attachment_response(rel_path)
    assert response.status_code == 200
    assert response.content == png_bytes
    assert response['Content-Type'] == 'image/png'
    assert 'recibo_luz.png' in response['Content-Disposition']

    # 3. Backups service backed by GCS (info, create, list, download, delete)
    info = backup_services.get_backup_info()
    assert info.storage_backend == 'gcs'
    assert info.attachments_dir == 'gs://mf-unit-test-bucket/attachments'
    assert info.backups_dir == 'gs://mf-unit-test-bucket/backups'
    assert info.attachments_count == 1
    assert info.backups_count == 0

    created_backup = backup_services.create_local_backup()
    assert f'backups/{created_backup.filename}' in fake_gcs

    listed_backups = backup_services.list_local_backups()
    assert [b.filename for b in listed_backups] == [created_backup.filename]

    zip_bytes, safe_name = backup_services.read_local_backup_bytes(
        created_backup.filename
    )
    assert safe_name == created_backup.filename
    with zipfile.ZipFile(io.BytesIO(zip_bytes), 'r') as zf:
        assert f'attachments/{rel_path}' in zf.namelist()
        assert zf.read(f'attachments/{rel_path}') == png_bytes

    # Delete attachment from GCS and confirm 404
    tx_attachments.delete_attachment_file(rel_path)
    assert f'attachments/{rel_path}' not in fake_gcs
    with pytest.raises(DomainError) as not_found_exc:
        tx_attachments.build_attachment_response(rel_path)
    assert not_found_exc.value.code == 'ATTACHMENT_NOT_FOUND'

    # Delete backup from GCS and confirm 404 on second delete
    backup_services.delete_local_backup(created_backup.filename)
    assert backup_services.list_local_backups() == []
    with pytest.raises(DomainError) as missing_bk_exc:
        backup_services.delete_local_backup(created_backup.filename)
    assert missing_bk_exc.value.code == 'BACKUP_NOT_FOUND'


@pytest.mark.django_db
def test_health_endpoint_non_sqlite_postgresql_branch(
    anon_client: Client,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(connection, 'vendor', 'postgresql')

    resp = anon_client.get('/api/v1/health')
    assert resp.status_code == 200
    data = resp.json()
    assert data['status'] == 'ok'
    assert data['db_journal_mode'] == 'postgresql'
    assert data['foreign_keys'] is True
    assert data['default_profile_id'] is not None
