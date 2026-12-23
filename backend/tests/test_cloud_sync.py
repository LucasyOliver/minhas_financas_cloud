from __future__ import annotations

import json
import os
import shutil
import sqlite3
import subprocess
import zipfile
from datetime import date, datetime, timedelta
from datetime import timezone as dt_timezone
from pathlib import Path
from typing import Any, Iterator

import pytest
from apps.accounts.models import Account, AccountType
from apps.backups import services as backup_services
from apps.backups import sync as backup_sync
from apps.backups.schemas import SyncConfigIn
from apps.profiles.models import Profile
from apps.transactions.models import Transaction, TransactionType
from core.exceptions import DomainError
from django.core.management import call_command
from django.db import connection, connections
from django.test import Client


@pytest.fixture
def isolated_sync_data_dir(settings, tmp_path: Path) -> Path:
    """Isolates DATA_DIR, BACKUPS_DIR and ATTACHMENTS_DIR in tmp_path."""
    data_dir = tmp_path / 'data'
    backups_dir = data_dir / 'backups'
    attachments_dir = data_dir / 'attachments'
    backups_dir.mkdir(parents=True, exist_ok=True)
    attachments_dir.mkdir(parents=True, exist_ok=True)
    settings.DATA_DIR = data_dir
    settings.BACKUPS_DIR = backups_dir
    settings.ATTACHMENTS_DIR = attachments_dir
    return data_dir


@pytest.fixture
def wal_sync_env(
    settings,
    tmp_path: Path,
    api_client: Client,
) -> Iterator[dict[str, Path]]:
    """Isolates Django onto a real file-backed SQLite WAL DB in tmp_path."""
    orig_data_dir = settings.DATA_DIR
    orig_database_path = settings.DATABASE_PATH
    orig_databases_name = settings.DATABASES['default']['NAME']
    orig_conn_name = connections['default'].settings_dict['NAME']
    orig_backups_dir = settings.BACKUPS_DIR
    orig_attachments_dir = settings.ATTACHMENTS_DIR

    # Keep the shared in-memory pytest-django database alive while
    # connections.close_all() runs during backup/restore.
    keepalive_conn: sqlite3.Connection | None = None
    if str(orig_conn_name).startswith('file:'):
        keepalive_conn = sqlite3.connect(str(orig_conn_name), uri=True)

    data_dir = tmp_path / 'data'
    db_path = data_dir / 'db.sqlite3'
    backups_dir = data_dir / 'backups'
    attachments_dir = data_dir / 'attachments'
    cloud_dir = tmp_path / 'cloud_folder'
    backups_dir.mkdir(parents=True, exist_ok=True)
    attachments_dir.mkdir(parents=True, exist_ok=True)

    settings.DATA_DIR = data_dir
    settings.DATABASE_PATH = db_path
    settings.DATABASES['default']['NAME'] = db_path
    connections['default'].settings_dict['NAME'] = str(db_path)
    connections.close_all()
    settings.BACKUPS_DIR = backups_dir
    settings.ATTACHMENTS_DIR = attachments_dir

    try:
        from tests.conftest import ensure_client_authenticated

        call_command('migrate', interactive=False, verbosity=0)
        ensure_client_authenticated(api_client)
        yield {
            'data_dir': data_dir,
            'db_path': db_path,
            'backups_dir': backups_dir,
            'attachments_dir': attachments_dir,
            'cloud_dir': cloud_dir,
        }
    finally:
        connections.close_all()
        settings.DATA_DIR = orig_data_dir
        settings.DATABASE_PATH = orig_database_path
        settings.DATABASES['default']['NAME'] = orig_databases_name
        connections['default'].settings_dict['NAME'] = orig_conn_name
        settings.BACKUPS_DIR = orig_backups_dir
        settings.ATTACHMENTS_DIR = orig_attachments_dir
        connections['default'].ensure_connection()
        if keepalive_conn is not None:
            keepalive_conn.close()


def _rewrite_zip_manifest_timestamp(
    src_zip: Path,
    dest_zip: Path,
    *,
    created_at: datetime,
    device_name: str,
) -> dict[str, Any]:
    """Copies a valid backup zip updating created_at and device_name."""
    with zipfile.ZipFile(src_zip, 'r') as zin:
        manifest = json.loads(zin.read('manifest.json').decode('utf-8'))
        manifest['created_at'] = created_at.isoformat()
        manifest['device_name'] = device_name
        with zipfile.ZipFile(
            dest_zip,
            'w',
            compression=zipfile.ZIP_DEFLATED,
        ) as zout:
            for item in zin.infolist():
                if item.filename == 'manifest.json':
                    zout.writestr(
                        'manifest.json',
                        json.dumps(manifest, indent=2, ensure_ascii=False),
                    )
                else:
                    zout.writestr(item, zin.read(item.filename))
    return manifest


@pytest.mark.django_db
def test_sync_config_defaults_persistence_and_validations(
    api_client: Client,
    json_request,
    isolated_sync_data_dir: Path,
    tmp_path: Path,
) -> None:
    data_dir = isolated_sync_data_dir

    # 1. Initial state before any configuration
    cfg_resp = api_client.get('/api/v1/backups/sync/config')
    assert cfg_resp.status_code == 200
    cfg_data = cfg_resp.json()
    assert cfg_data['provider'] == 'none'
    assert cfg_data['keep_last_n'] == 10
    assert cfg_data['device_name']
    assert cfg_data['last_synced_at'] is None

    status_resp = api_client.get('/api/v1/backups/sync/status')
    assert status_resp.status_code == 200
    status_data = status_resp.json()
    assert status_data['state'] == 'not_configured'
    assert status_data['latest_remote'] is None
    assert status_data['remote_backups_count'] == 0

    remote_resp = api_client.get('/api/v1/backups/sync/remote')
    assert remote_resp.status_code == 200
    assert remote_resp.json() == []

    # Push and pull rejected when provider == 'none'
    push_unconf = api_client.post('/api/v1/backups/sync/push')
    assert push_unconf.status_code == 400
    assert push_unconf.json()['code'] == 'SYNC_NOT_CONFIGURED'

    pull_unconf = api_client.post(
        '/api/v1/backups/sync/pull',
        data='',
        content_type='application/json',
    )
    assert pull_unconf.status_code == 400
    assert pull_unconf.json()['code'] == 'SYNC_NOT_CONFIGURED'

    # 2. Invalid local_folder (empty and existing file)
    empty_folder_resp = json_request(
        'put',
        '/api/v1/backups/sync/config',
        {'provider': 'local_folder', 'sync_folder_path': '   '},
    )
    assert empty_folder_resp.status_code == 400
    assert empty_folder_resp.json()['code'] == 'INVALID_SYNC_FOLDER'

    existing_file = tmp_path / 'not_a_directory.txt'
    existing_file.write_text('file-content', encoding='utf-8')
    file_as_folder_resp = json_request(
        'put',
        '/api/v1/backups/sync/config',
        {
            'provider': 'local_folder',
            'sync_folder_path': str(existing_file),
        },
    )
    assert file_as_folder_resp.status_code == 400
    assert file_as_folder_resp.json()['code'] == 'INVALID_SYNC_FOLDER'

    # 3. Invalid rclone_remote values
    for bad_remote in (
        '',
        'gdrive_without_colon',
        '-v:MinhasFinancas',
        '--config=/etc/passwd:folder',
        'gdrive:../escape',
        'gdrive:sub/./folder',
        'gdrive:folder;rm -rf /',
        ':only_path',
    ):
        resp = json_request(
            'put',
            '/api/v1/backups/sync/config',
            {'provider': 'rclone', 'rclone_remote': bad_remote},
        )
        assert resp.status_code == 400, f'Expected 400 for {bad_remote!r}'
        assert resp.json()['code'] == 'INVALID_RCLONE_REMOTE'

    # 4. keep_last_n outside 1..100 rejected via HTTP and service layer
    for bad_keep in (0, -5, 101):
        resp = json_request(
            'put',
            '/api/v1/backups/sync/config',
            {'provider': 'none', 'keep_last_n': bad_keep},
        )
        assert resp.status_code in {400, 422}

        with pytest.raises(DomainError) as exc_info:
            backup_sync.update_sync_config(
                SyncConfigIn.model_construct(
                    provider='none',
                    keep_last_n=bad_keep,
                )
            )
        assert exc_info.value.status_code == 400
        assert exc_info.value.code == 'INVALID_SYNC_CONFIG'

    # 5. Valid local_folder creates missing directory and persists JSON
    new_sync_dir = tmp_path / 'nested' / 'gdrive_sync'
    assert not new_sync_dir.exists()
    save_resp = json_request(
        'put',
        '/api/v1/backups/sync/config',
        {
            'provider': 'local_folder',
            'provider_label': 'Google Drive',
            'sync_folder_path': str(new_sync_dir),
            'device_name': 'PC-Ubuntu',
            'auto_backup_on_close': True,
            'auto_check_on_startup': True,
            'keep_last_n': 5,
        },
    )
    assert save_resp.status_code == 200
    saved = save_resp.json()
    assert new_sync_dir.is_dir()
    assert saved['provider'] == 'local_folder'
    assert saved['sync_folder_path'] == str(new_sync_dir.resolve())
    assert saved['device_name'] == 'PC-Ubuntu'
    assert saved['keep_last_n'] == 5
    assert saved['auto_backup_on_close'] is True

    config_file = data_dir / 'sync_config.json'
    assert config_file.is_file()
    persisted = json.loads(config_file.read_text(encoding='utf-8'))
    assert persisted['provider'] == 'local_folder'
    assert persisted['device_name'] == 'PC-Ubuntu'
    assert persisted['keep_last_n'] == 5

    # Empty remote folder -> status 'local_newer' and pull returns 404
    empty_status = api_client.get('/api/v1/backups/sync/status').json()
    assert empty_status['state'] == 'local_newer'
    assert empty_status['remote_backups_count'] == 0

    pull_empty = json_request('post', '/api/v1/backups/sync/pull', {})
    assert pull_empty.status_code == 404
    assert pull_empty.json()['code'] == 'NO_REMOTE_BACKUP'

    pull_missing = json_request(
        'post',
        '/api/v1/backups/sync/pull',
        {'filename': 'missing_backup.zip'},
    )
    assert pull_missing.status_code == 404
    assert pull_missing.json()['code'] == 'NO_REMOTE_BACKUP'

    # If configured folder disappears externally, status reports 'error'
    shutil.rmtree(new_sync_dir)
    missing_dir_status = api_client.get('/api/v1/backups/sync/status').json()
    assert missing_dir_status['state'] == 'error'

    # Corrupted sync_config.json safely falls back to defaults
    config_file.write_text('{corrupted json', encoding='utf-8')
    fallback_cfg = backup_sync.get_sync_config()
    assert fallback_cfg.provider == 'none'
    assert fallback_cfg.device_name

    config_file.write_text('["not-a-dict"]', encoding='utf-8')
    fallback_list_cfg = backup_sync.get_sync_config()
    assert fallback_list_cfg.provider == 'none'


@pytest.mark.django_db(transaction=True)
def test_multi_device_sync_flow_wal_sqlite(
    api_client: Client,
    json_request,
    wal_sync_env: dict[str, Path],
    tmp_path: Path,
) -> None:
    backups_dir = wal_sync_env['backups_dir']
    attachments_dir = wal_sync_env['attachments_dir']
    cloud_dir = wal_sync_env['cloud_dir']

    # Confirm SQLite file-backed DB in WAL mode
    with connection.cursor() as cursor:
        journal_mode = cursor.execute('PRAGMA journal_mode;').fetchone()[0]
    assert str(journal_mode).lower() == 'wal'

    # 1. Create domain data + physical receipt on "PC-Ubuntu"
    (attachments_dir / '.gitkeep').write_text('', encoding='utf-8')
    profile = Profile.objects.create(
        name='Perfil Sync WAL',
        icon='wallet',
        color='#2563EB',
        is_default=False,
        is_archived=False,
    )
    account = Account.objects.create(
        profile=profile,
        name='Conta Principal PC',
        account_type=AccountType.CHECKING,
        initial_balance_cents=250000,
    )
    pc_receipt_rel = '2026/comprovante_pc.bin'
    pc_receipt_bytes = b'\x89PNG\r\n\x1a\nPC-UBUNTU-RECEIPT-DATA-001'
    pc_receipt_file = attachments_dir / pc_receipt_rel
    pc_receipt_file.parent.mkdir(parents=True, exist_ok=True)
    pc_receipt_file.write_bytes(pc_receipt_bytes)

    Transaction.objects.create(
        profile=profile,
        type=TransactionType.EXPENSE,
        description='Mercado PC Inicial',
        amount_cents=18500,
        date_transaction=date(2026, 7, 1),
        date_due=date(2026, 7, 1),
        date_effective=date(2026, 7, 1),
        is_effective=True,
        account=account,
        attachment_path=pc_receipt_rel,
    )

    # Configure local_folder with keep_last_n=2 and device_name='PC-Ubuntu'
    cfg_resp = json_request(
        'put',
        '/api/v1/backups/sync/config',
        {
            'provider': 'local_folder',
            'provider_label': 'Google Drive',
            'sync_folder_path': str(cloud_dir),
            'device_name': 'PC-Ubuntu',
            'keep_last_n': 2,
        },
    )
    assert cfg_resp.status_code == 200
    assert cloud_dir.is_dir()

    # Non-backup noise files in cloud_dir must be ignored by listing/rotation
    (cloud_dir / '.hidden.zip').write_bytes(b'ignored')
    (cloud_dir / 'pre_restore_ignored.zip').write_bytes(b'ignored')
    (cloud_dir / 'corrupt.zip').write_bytes(b'not-a-zip')
    unrelated_zip = cloud_dir / 'unrelated.zip'
    with zipfile.ZipFile(unrelated_zip, 'w') as zf:
        zf.writestr('hello.txt', 'not a minhas financas backup')

    # 2. First push -> zip created with device_name='PC-Ubuntu' in manifest
    push1_resp = api_client.post('/api/v1/backups/sync/push')
    assert push1_resp.status_code == 200
    push1_data = push1_resp.json()
    assert push1_data['status'] == 'pushed'
    assert push1_data['device_name'] == 'PC-Ubuntu'
    push1_filename = push1_data['filename']
    push1_zip = cloud_dir / push1_filename
    assert push1_zip.is_file()

    with zipfile.ZipFile(push1_zip, 'r') as zf:
        manifest1 = json.loads(zf.read('manifest.json').decode('utf-8'))
        assert manifest1['device_name'] == 'PC-Ubuntu'
        assert manifest1['attachments_count'] == 1
        assert manifest1['db_sha256']
        assert zf.read(f'attachments/{pc_receipt_rel}') == pc_receipt_bytes

    status1 = api_client.get('/api/v1/backups/sync/status').json()
    assert status1['state'] == 'up_to_date'
    assert status1['remote_backups_count'] == 1
    assert status1['latest_remote']['device_name'] == 'PC-Ubuntu'

    # 3. Add another local transaction -> status becomes 'local_newer'
    Transaction.objects.create(
        profile=profile,
        type=TransactionType.EXPENSE,
        description='Internet PC Segundo',
        amount_cents=12000,
        date_transaction=date(2026, 7, 2),
        date_due=date(2026, 7, 2),
        date_effective=date(2026, 7, 2),
        is_effective=True,
        account=account,
    )
    status_local = api_client.get('/api/v1/backups/sync/status').json()
    assert status_local['state'] == 'local_newer'

    # 4. Two more pushes (total 3) -> rotation keeps only keep_last_n=2
    base_ts = datetime.now(dt_timezone.utc).timestamp()
    os.utime(push1_zip, (base_ts - 120, base_ts - 120))

    push2_resp = api_client.post('/api/v1/backups/sync/push')
    assert push2_resp.status_code == 200
    push2_filename = push2_resp.json()['filename']
    push2_zip = cloud_dir / push2_filename
    os.utime(push2_zip, (base_ts - 60, base_ts - 60))

    Transaction.objects.create(
        profile=profile,
        type=TransactionType.INCOME,
        description='Freela PC Terceiro',
        amount_cents=80000,
        date_transaction=date(2026, 7, 3),
        date_due=date(2026, 7, 3),
        date_effective=date(2026, 7, 3),
        is_effective=True,
        account=account,
    )
    push3_resp = api_client.post('/api/v1/backups/sync/push')
    assert push3_resp.status_code == 200
    push3_filename = push3_resp.json()['filename']

    managed_zips = sorted(
        p.name for p in cloud_dir.glob('minhas_financas_backup_*.zip')
    )
    assert len(managed_zips) == 2
    assert push1_filename not in managed_zips
    assert push2_filename in managed_zips
    assert push3_filename in managed_zips

    # 5. Simulate a newer backup arriving from 'Android-Celular'
    # Build a real valid backup reflecting Android edits, then restore local
    # back to push3 before dropping the Android zip into cloud_dir.
    android_receipt_rel = '2026/comprovante_android.bin'
    android_receipt_bytes = b'ANDROID-MOBILE-RECEIPT-EXACT-BYTES-999'
    android_receipt_file = attachments_dir / android_receipt_rel
    android_receipt_file.write_bytes(android_receipt_bytes)
    Transaction.objects.create(
        profile=profile,
        type=TransactionType.EXPENSE,
        description='Padaria Android',
        amount_cents=3450,
        date_transaction=date(2026, 7, 4),
        date_due=date(2026, 7, 4),
        date_effective=date(2026, 7, 4),
        is_effective=True,
        account=account,
        attachment_path=android_receipt_rel,
    )

    android_raw_zip = tmp_path / 'android_raw.zip'
    backup_services.build_backup_zip_to_path(
        android_raw_zip,
        device_name='Android-Celular',
    )
    android_filename = 'minhas_financas_backup_20990101_120000.zip'
    android_staged_zip = tmp_path / android_filename
    android_manifest = _rewrite_zip_manifest_timestamp(
        android_raw_zip,
        android_staged_zip,
        created_at=datetime.now(dt_timezone.utc) + timedelta(minutes=10),
        device_name='Android-Celular',
    )

    # Rewind PC local state back to push3 (synchronized baseline)
    rewind_resp = json_request(
        'post',
        '/api/v1/backups/sync/pull',
        {'filename': push3_filename},
    )
    assert rewind_resp.status_code == 200
    assert api_client.get('/api/v1/backups/sync/status').json()['state'] == (
        'up_to_date'
    )
    assert not android_receipt_file.exists()
    assert not Transaction.objects.filter(
        description='Padaria Android'
    ).exists()

    # Now drop the newer Android backup into cloud_dir
    shutil.copy2(android_staged_zip, cloud_dir / android_filename)

    # 5a. Local has not diverged -> 'remote_newer' from Android-Celular
    remote_newer_status = api_client.get('/api/v1/backups/sync/status').json()
    assert remote_newer_status['state'] == 'remote_newer'
    assert remote_newer_status['latest_remote']['filename'] == android_filename
    assert (
        remote_newer_status['latest_remote']['device_name']
        == 'Android-Celular'
    )
    assert (
        remote_newer_status['latest_remote']['db_sha256']
        == android_manifest['db_sha256']
    )

    # GET /sync/remote lists backups with device_name and db_sha256
    remote_list = api_client.get('/api/v1/backups/sync/remote').json()
    assert len(remote_list) == 3
    assert remote_list[0]['filename'] == android_filename
    assert remote_list[0]['device_name'] == 'Android-Celular'
    assert remote_list[0]['db_sha256'] == android_manifest['db_sha256']
    assert remote_list[0]['attachments_count'] == 2
    assert any(item['device_name'] == 'PC-Ubuntu' for item in remote_list[1:])

    # 5b. Mutate local DB after last sync -> 'diverged'
    reloaded_profile = Profile.objects.get(name='Perfil Sync WAL')
    reloaded_account = Account.objects.get(
        profile=reloaded_profile,
        name='Conta Principal PC',
    )
    Transaction.objects.create(
        profile=reloaded_profile,
        type=TransactionType.EXPENSE,
        description='Gasto Conflitante PC',
        amount_cents=7700,
        date_transaction=date(2026, 7, 5),
        date_due=date(2026, 7, 5),
        date_effective=date(2026, 7, 5),
        is_effective=True,
        account=reloaded_account,
    )
    diverged_status = api_client.get('/api/v1/backups/sync/status').json()
    assert diverged_status['state'] == 'diverged'

    # 6. Path traversal rejection on POST /sync/pull
    for bad_name in (
        '../evil.zip',
        'sub/evil.zip',
        'sub\\evil.zip',
        '-option.zip',
        'not_a_zip.txt',
    ):
        bad_pull = json_request(
            'post',
            '/api/v1/backups/sync/pull',
            {'filename': bad_name},
        )
        assert bad_pull.status_code == 400, f'Expected 400 for {bad_name!r}'
        assert bad_pull.json()['code'] == 'INVALID_BACKUP_FILENAME'

    # 7. Default pull (latest -> Android-Celular) restores DB + receipts
    pull_latest = json_request('post', '/api/v1/backups/sync/pull', {})
    assert pull_latest.status_code == 200
    pull_latest_data = pull_latest.json()
    assert pull_latest_data['status'] == 'restored'
    assert pull_latest_data['restored_attachments_count'] == 2
    safety_latest = pull_latest_data['safety_backup_filename']
    assert safety_latest.startswith('pre_restore_')
    assert (backups_dir / safety_latest).is_file()

    assert Transaction.objects.filter(description='Padaria Android').exists()
    assert not Transaction.objects.filter(
        description='Gasto Conflitante PC'
    ).exists()
    assert pc_receipt_file.read_bytes() == pc_receipt_bytes
    assert android_receipt_file.read_bytes() == android_receipt_bytes
    assert api_client.get('/api/v1/backups/sync/status').json()['state'] == (
        'up_to_date'
    )

    # 8. Named pull specifying older PC backup restores original PC state
    pull_named_pc = json_request(
        'post',
        '/api/v1/backups/sync/pull',
        {'filename': push2_filename},
    )
    assert pull_named_pc.status_code == 200
    pull_named_pc_data = pull_named_pc.json()
    assert pull_named_pc_data['status'] == 'restored'
    assert pull_named_pc_data['restored_attachments_count'] == 1
    safety_pc = pull_named_pc_data['safety_backup_filename']
    assert safety_pc.startswith('pre_restore_')
    assert (backups_dir / safety_pc).is_file()

    assert Transaction.objects.filter(
        description='Mercado PC Inicial'
    ).exists()
    assert Transaction.objects.filter(
        description='Internet PC Segundo'
    ).exists()
    assert not Transaction.objects.filter(
        description='Freela PC Terceiro'
    ).exists()
    assert not Transaction.objects.filter(
        description='Padaria Android'
    ).exists()
    assert pc_receipt_file.read_bytes() == pc_receipt_bytes
    assert not android_receipt_file.exists()

    # Pull explicitly naming the latest Android backup returns to 'up_to_date'
    pull_named_android = json_request(
        'post',
        '/api/v1/backups/sync/pull',
        {'filename': android_filename},
    )
    assert pull_named_android.status_code == 200
    assert Transaction.objects.filter(description='Padaria Android').exists()
    assert android_receipt_file.read_bytes() == android_receipt_bytes
    assert api_client.get('/api/v1/backups/sync/status').json()['state'] == (
        'up_to_date'
    )


@pytest.mark.django_db
def test_rclone_missing_timeout_and_error_handling(
    api_client: Client,
    json_request,
    isolated_sync_data_dir: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Configure rclone provider (normalizes trailing slash)
    cfg_resp = json_request(
        'put',
        '/api/v1/backups/sync/config',
        {
            'provider': 'rclone',
            'provider_label': 'rclone Google Drive',
            'rclone_remote': 'gdrive:MinhasFinancas/',
            'device_name': 'PC-Rclone',
            'keep_last_n': 2,
        },
    )
    assert cfg_resp.status_code == 200
    assert cfg_resp.json()['rclone_remote'] == 'gdrive:MinhasFinancas'

    # 1. rclone missing -> 400 RCLONE_NOT_INSTALLED
    monkeypatch.setattr(shutil, 'which', lambda cmd: None)

    def _raise_not_found(*args, **kwargs):
        raise FileNotFoundError('rclone')

    monkeypatch.setattr(subprocess, 'run', _raise_not_found)

    status_missing = api_client.get('/api/v1/backups/sync/status').json()
    assert status_missing['rclone_available'] is False
    assert status_missing['state'] == 'error'

    remote_missing = api_client.get('/api/v1/backups/sync/remote')
    assert remote_missing.status_code == 400
    assert remote_missing.json()['code'] == 'RCLONE_NOT_INSTALLED'

    push_missing = api_client.post('/api/v1/backups/sync/push')
    assert push_missing.status_code == 400
    assert push_missing.json()['code'] == 'RCLONE_NOT_INSTALLED'

    pull_missing = json_request('post', '/api/v1/backups/sync/pull', {})
    assert pull_missing.status_code == 400
    assert pull_missing.json()['code'] == 'RCLONE_NOT_INSTALLED'

    # 2. rclone timeout -> 504 RCLONE_TIMEOUT
    monkeypatch.setattr(shutil, 'which', lambda cmd: '/usr/bin/rclone')

    def _raise_timeout(*args, **kwargs):
        raise subprocess.TimeoutExpired(cmd=['rclone', 'lsjson'], timeout=30)

    monkeypatch.setattr(subprocess, 'run', _raise_timeout)
    timeout_resp = api_client.get('/api/v1/backups/sync/remote')
    assert timeout_resp.status_code == 504
    assert timeout_resp.json()['code'] == 'RCLONE_TIMEOUT'

    # 3. rclone non-zero exit -> 502 RCLONE_ERROR
    monkeypatch.setattr(
        subprocess,
        'run',
        lambda *args, **kwargs: subprocess.CompletedProcess(
            args=args[0],
            returncode=1,
            stdout='',
            stderr='token expired',
        ),
    )
    err_resp = api_client.get('/api/v1/backups/sync/remote')
    assert err_resp.status_code == 502
    assert err_resp.json()['code'] == 'RCLONE_ERROR'

    # 4. rclone lsjson directory not found (exit 3) -> empty list
    monkeypatch.setattr(
        subprocess,
        'run',
        lambda *args, **kwargs: subprocess.CompletedProcess(
            args=args[0],
            returncode=3,
            stdout='',
            stderr='directory not found',
        ),
    )
    empty_resp = api_client.get('/api/v1/backups/sync/remote')
    assert empty_resp.status_code == 200
    assert empty_resp.json() == []

    # 5. rclone lsjson returning malformed JSON -> 502 RCLONE_ERROR
    monkeypatch.setattr(
        subprocess,
        'run',
        lambda *args, **kwargs: subprocess.CompletedProcess(
            args=args[0],
            returncode=0,
            stdout='{not-valid-json',
            stderr='',
        ),
    )
    bad_json_resp = api_client.get('/api/v1/backups/sync/remote')
    assert bad_json_resp.status_code == 502
    assert bad_json_resp.json()['code'] == 'RCLONE_ERROR'


@pytest.mark.django_db(transaction=True)
def test_rclone_mocked_list_push_rotate_status_and_pull(
    api_client: Client,
    json_request,
    wal_sync_env: dict[str, Path],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    backups_dir = wal_sync_env['backups_dir']
    attachments_dir = wal_sync_env['attachments_dir']
    remote_store = tmp_path / 'fake_rclone_store'
    remote_store.mkdir(parents=True, exist_ok=True)

    # Seed WAL DB + receipt
    profile = Profile.objects.create(
        name='Perfil Rclone',
        icon='cloud',
        color='#0EA5E9',
        is_default=False,
        is_archived=False,
    )
    account = Account.objects.create(
        profile=profile,
        name='Conta Rclone',
        account_type=AccountType.CHECKING,
        initial_balance_cents=50000,
    )
    receipt_rel = 'rclone/comprovante.txt'
    receipt_bytes = b'comprovante-rclone-original-42'
    receipt_file = attachments_dir / receipt_rel
    receipt_file.parent.mkdir(parents=True, exist_ok=True)
    receipt_file.write_bytes(receipt_bytes)

    Transaction.objects.create(
        profile=profile,
        type=TransactionType.EXPENSE,
        description='Assinatura Nuvem Original',
        amount_cents=4990,
        date_transaction=date(2026, 8, 1),
        date_due=date(2026, 8, 1),
        date_effective=date(2026, 8, 1),
        is_effective=True,
        account=account,
        attachment_path=receipt_rel,
    )

    cfg_resp = json_request(
        'put',
        '/api/v1/backups/sync/config',
        {
            'provider': 'rclone',
            'provider_label': 'OneDrive (rclone)',
            'rclone_remote': 'onedrive:BackupsMF',
            'device_name': 'PC-Rclone',
            'keep_last_n': 2,
        },
    )
    assert cfg_resp.status_code == 200

    # Pre-seed 2 older remote backups so push triggers rclone rotation
    old1 = remote_store / 'minhas_financas_backup_20260101_100000.zip'
    old2 = remote_store / 'minhas_financas_backup_20260102_100000.zip'
    old1.write_bytes(b'old-backup-1')
    old2.write_bytes(b'old-backup-2')
    remote_mod_times: dict[str, str] = {
        old1.name: '2026-01-01T10:00:00.123456789Z',
        old2.name: '2026-01-02T10:00:00.987654321+00:00',
    }
    recorded_calls: list[tuple[list[str], dict[str, Any]]] = []

    monkeypatch.setattr(shutil, 'which', lambda cmd: '/usr/bin/rclone')

    def _fake_subprocess_run(
        cmd: list[str],
        **kwargs: Any,
    ) -> subprocess.CompletedProcess[str]:
        recorded_calls.append((list(cmd), dict(kwargs)))
        assert cmd[0] == 'rclone'
        assert not kwargs.get('shell', False)

        subcmd = cmd[1]
        if subcmd == 'lsjson':
            entries: list[dict[str, Any]] = [
                {
                    'Name': 'subfolder',
                    'Size': -1,
                    'IsDir': True,
                    'ModTime': '2026-01-03T00:00:00.000000000Z',
                },
                {
                    'Name': 'pre_restore_20260102_100000.zip',
                    'Size': 50,
                    'IsDir': False,
                    'ModTime': '2026-01-03T00:00:00.000000000Z',
                },
                {
                    'Name': '.hidden.zip',
                    'Size': 10,
                    'IsDir': False,
                    'ModTime': '2026-01-03T00:00:00.000000000Z',
                },
                {
                    'Name': 'notes.txt',
                    'Size': 10,
                    'IsDir': False,
                    'ModTime': '2026-01-03T00:00:00.000000000Z',
                },
            ]
            for file_path in remote_store.glob('*.zip'):
                entries.append(
                    {
                        'Name': file_path.name,
                        'Size': file_path.stat().st_size,
                        'IsDir': False,
                        'ModTime': remote_mod_times.get(
                            file_path.name,
                            '2026-12-23T19:30:45.123456789Z',
                        ),
                    }
                )
            return subprocess.CompletedProcess(
                args=cmd,
                returncode=0,
                stdout=json.dumps(entries),
                stderr='',
            )

        if subcmd == 'copyto':
            src, dst = cmd[2], cmd[3]
            if dst.startswith('onedrive:BackupsMF/'):
                filename = dst.split('/', 1)[1]
                shutil.copy2(Path(src), remote_store / filename)
                remote_mod_times[filename] = '2026-12-23T20:00:00.555666777Z'
                return subprocess.CompletedProcess(
                    args=cmd,
                    returncode=0,
                    stdout='',
                    stderr='',
                )
            if src.startswith('onedrive:BackupsMF/'):
                filename = src.split('/', 1)[1]
                source_file = remote_store / filename
                if not source_file.is_file():
                    return subprocess.CompletedProcess(
                        args=cmd,
                        returncode=3,
                        stdout='',
                        stderr='object not found',
                    )
                shutil.copy2(source_file, Path(dst))
                return subprocess.CompletedProcess(
                    args=cmd,
                    returncode=0,
                    stdout='',
                    stderr='',
                )

        if subcmd == 'deletefile':
            target = cmd[2]
            filename = target.split('/', 1)[1]
            (remote_store / filename).unlink(missing_ok=True)
            remote_mod_times.pop(filename, None)
            return subprocess.CompletedProcess(
                args=cmd,
                returncode=0,
                stdout='',
                stderr='',
            )

        raise AssertionError(f'Unexpected rclone command: {cmd!r}')

    monkeypatch.setattr(subprocess, 'run', _fake_subprocess_run)

    # 1. list_remote_backups parses nanosecond timestamps and filters noise
    listed_before = api_client.get('/api/v1/backups/sync/remote').json()
    assert [item['filename'] for item in listed_before] == [
        old2.name,
        old1.name,
    ]
    assert listed_before[0]['created_at'].startswith('2026-01-02T10:00:00')

    # 2. push invokes rclone copyto without shell=True and rotates old1
    push_resp = api_client.post('/api/v1/backups/sync/push')
    assert push_resp.status_code == 200
    pushed_filename = push_resp.json()['filename']
    assert (remote_store / pushed_filename).is_file()
    assert not old1.exists()
    assert old2.exists()

    copyto_push_calls = [
        cmd
        for cmd, _ in recorded_calls
        if cmd[:2] == ['rclone', 'copyto']
        and cmd[3] == f'onedrive:BackupsMF/{pushed_filename}'
    ]
    assert len(copyto_push_calls) == 1
    delete_calls = [
        cmd for cmd, _ in recorded_calls if cmd[:2] == ['rclone', 'deletefile']
    ]
    assert delete_calls == [
        ['rclone', 'deletefile', f'onedrive:BackupsMF/{old1.name}']
    ]

    # 3. rclone status fallback states (no db_sha256 in lsjson)
    status_up = api_client.get('/api/v1/backups/sync/status').json()
    assert status_up['rclone_available'] is True
    assert status_up['state'] == 'up_to_date'

    # Local change while remote filename stays the same -> 'local_newer'
    Transaction.objects.create(
        profile=profile,
        type=TransactionType.EXPENSE,
        description='Lançamento Local Antes Pull Rclone',
        amount_cents=9900,
        date_transaction=date(2026, 8, 2),
        date_due=date(2026, 8, 2),
        date_effective=date(2026, 8, 2),
        is_effective=True,
        account=account,
    )
    receipt_file.write_bytes(b'corrupted-locally')
    assert api_client.get('/api/v1/backups/sync/status').json()['state'] == (
        'local_newer'
    )

    # New remote file appears while local also changed -> 'diverged'
    newer_remote_name = 'minhas_financas_backup_20990101_000000.zip'
    shutil.copy2(
        remote_store / pushed_filename,
        remote_store / newer_remote_name,
    )
    remote_mod_times[newer_remote_name] = '2099-01-01T00:00:00.111222333Z'
    assert api_client.get('/api/v1/backups/sync/status').json()['state'] == (
        'diverged'
    )

    # 4. pull downloads valid zip via rclone copyto and restores DB + receipt
    pull_resp = api_client.post(
        '/api/v1/backups/sync/pull',
        data='',
        content_type='application/json',
    )
    assert pull_resp.status_code == 200
    pull_data = pull_resp.json()
    assert pull_data['status'] == 'restored'
    assert pull_data['restored_attachments_count'] == 1
    assert (backups_dir / pull_data['safety_backup_filename']).is_file()

    assert Transaction.objects.filter(
        description='Assinatura Nuvem Original'
    ).exists()
    assert not Transaction.objects.filter(
        description='Lançamento Local Antes Pull Rclone'
    ).exists()
    assert receipt_file.read_bytes() == receipt_bytes
    assert api_client.get('/api/v1/backups/sync/status').json()['state'] == (
        'up_to_date'
    )

    # If yet another newer remote appears when local is clean -> 'remote_newer'
    newest_name = 'minhas_financas_backup_20990202_000000.zip'
    shutil.copy2(
        remote_store / pushed_filename,
        remote_store / newest_name,
    )
    remote_mod_times[newest_name] = '2099-02-02T00:00:00.111222333Z'
    assert api_client.get('/api/v1/backups/sync/status').json()['state'] == (
        'remote_newer'
    )

    copyto_pull_calls = [
        cmd
        for cmd, _ in recorded_calls
        if cmd[:2] == ['rclone', 'copyto']
        and cmd[2] == f'onedrive:BackupsMF/{newer_remote_name}'
    ]
    assert len(copyto_pull_calls) == 1


@pytest.mark.django_db
def test_auto_backup_on_close_hook_and_helpers(
    isolated_sync_data_dir: Path,
    tmp_path: Path,
) -> None:
    cloud_dir = tmp_path / 'auto_close_cloud'

    # 1. provider == 'none' -> does nothing
    assert backup_sync.run_auto_backup_on_close_if_enabled() is None

    # 2. local_folder with auto_backup_on_close=False -> does nothing
    backup_sync.update_sync_config(
        SyncConfigIn(
            provider='local_folder',
            sync_folder_path=str(cloud_dir),
            device_name='PC-AutoClose',
            auto_backup_on_close=False,
        )
    )
    assert backup_sync.run_auto_backup_on_close_if_enabled() is None
    assert list(cloud_dir.glob('*.zip')) == []

    # 3. local_folder with auto_backup_on_close=True -> pushes backup to cloud
    backup_sync.update_sync_config(
        SyncConfigIn(
            provider='local_folder',
            sync_folder_path=str(cloud_dir),
            device_name='PC-AutoClose',
            auto_backup_on_close=True,
        )
    )
    action = backup_sync.run_auto_backup_on_close_if_enabled()
    assert action is not None
    assert action.status == 'pushed'
    assert action.device_name == 'PC-AutoClose'
    created_zip = cloud_dir / action.filename
    assert created_zip.is_file()
    with zipfile.ZipFile(created_zip, 'r') as zf:
        manifest = json.loads(zf.read('manifest.json').decode('utf-8'))
        assert manifest['device_name'] == 'PC-AutoClose'

    # Helper edge-case coverage
    assert backup_sync._join_rclone_path('gdrive:', 'a.zip') == 'gdrive:a.zip'
    assert (
        backup_sync._join_rclone_path('gdrive:Folder/', 'a.zip')
        == 'gdrive:Folder/a.zip'
    )
    assert backup_sync._parse_iso_datetime(None) is None
    assert backup_sync._parse_iso_datetime('   ') is None
    assert backup_sync._parse_iso_datetime('not-a-date') is None
    naive_dt = backup_sync._parse_iso_datetime('2026-12-23T10:20:30')
    assert naive_dt is not None
    assert naive_dt.tzinfo == dt_timezone.utc
    assert backup_sync._read_zip_manifest_safely(tmp_path / 'nope.zip') is None
