from __future__ import annotations

import hashlib
import io
import json
import socket
import sqlite3
import sys
import threading
import zipfile
from contextlib import closing
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Iterator

import pytest
from apps.accounts.models import Account, AccountType
from apps.backups import services as backup_services
from apps.profiles.models import Profile
from apps.transactions.models import Transaction, TransactionType
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.db import connection, connections
from django.test import Client

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


def _make_valid_sqlite_bytes(tmp_path: Path, marker: str = 'ok') -> bytes:
    db_file = tmp_path / f'sample_{marker}.sqlite3'
    with closing(sqlite3.connect(str(db_file))) as conn:
        conn.execute('CREATE TABLE sample (id INTEGER PRIMARY KEY, val TEXT);')
        conn.execute('INSERT INTO sample (val) VALUES (?);', (marker,))
        conn.commit()
    return db_file.read_bytes()


def _build_zip_bytes(
    entries: dict[str, bytes | str],
    *,
    symlink_entries: dict[str, str] | None = None,
) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(
        buffer,
        mode='w',
        compression=zipfile.ZIP_DEFLATED,
    ) as zf:
        for name, data in entries.items():
            zf.writestr(name, data)
        if symlink_entries:
            for link_name, target in symlink_entries.items():
                info = zipfile.ZipInfo(link_name)
                info.create_system = 3
                info.external_attr = 0o120777 << 16
                zf.writestr(info, target)
    return buffer.getvalue()


@pytest.fixture
def isolated_backup_dirs(settings, tmp_path: Path) -> tuple[Path, Path]:
    backups_dir = tmp_path / 'backups'
    attachments_dir = tmp_path / 'attachments'
    backups_dir.mkdir(parents=True, exist_ok=True)
    attachments_dir.mkdir(parents=True, exist_ok=True)
    settings.BACKUPS_DIR = backups_dir
    settings.ATTACHMENTS_DIR = attachments_dir
    return backups_dir, attachments_dir


@pytest.fixture
def wal_file_database(
    settings,
    tmp_path: Path,
    api_client: Client,
) -> Iterator[dict[str, Path]]:
    """Isolates Django onto a real file-backed SQLite WAL DB in tmp_path."""
    orig_database_path = settings.DATABASE_PATH
    orig_databases_name = settings.DATABASES['default']['NAME']
    orig_conn_name = connections['default'].settings_dict['NAME']

    # Keep the shared in-memory pytest-django database alive while
    # connections.close_all() runs during backup/restore.
    keepalive_conn: sqlite3.Connection | None = None
    if str(orig_conn_name).startswith('file:'):
        keepalive_conn = sqlite3.connect(str(orig_conn_name), uri=True)

    db_path = tmp_path / 'db.sqlite3'
    backups_dir = tmp_path / 'backups'
    attachments_dir = tmp_path / 'attachments'
    backups_dir.mkdir(parents=True, exist_ok=True)
    attachments_dir.mkdir(parents=True, exist_ok=True)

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
            'db_path': db_path,
            'backups_dir': backups_dir,
            'attachments_dir': attachments_dir,
        }
    finally:
        connections.close_all()
        settings.DATABASE_PATH = orig_database_path
        settings.DATABASES['default']['NAME'] = orig_databases_name
        connections['default'].settings_dict['NAME'] = orig_conn_name
        connections['default'].ensure_connection()
        if keepalive_conn is not None:
            keepalive_conn.close()


@pytest.mark.django_db
def test_backup_info_local_crud_export_and_path_traversal(
    api_client: Client,
    isolated_backup_dirs: tuple[Path, Path],
) -> None:
    backups_dir, attachments_dir = isolated_backup_dirs

    # .gitkeep must not be counted as an attachment or backup
    (attachments_dir / '.gitkeep').write_text('', encoding='utf-8')
    (backups_dir / '.gitkeep').write_text('', encoding='utf-8')
    (backups_dir / 'readme.txt').write_text('ignore', encoding='utf-8')
    receipt = attachments_dir / '2026' / 'nota.txt'
    receipt.parent.mkdir(parents=True, exist_ok=True)
    receipt.write_bytes(b'comprovante-teste-123')

    # 1. GET /api/v1/backups/info
    info_resp = api_client.get('/api/v1/backups/info')
    assert info_resp.status_code == 200
    info_data = info_resp.json()
    assert info_data['backups_dir'] == str(backups_dir.resolve())
    assert info_data['attachments_dir'] == str(attachments_dir.resolve())
    assert info_data['attachments_count'] == 1
    assert info_data['backups_count'] == 0

    # 2. POST /api/v1/backups/local -> 201 (and collision suffix handling)
    create_resp = api_client.post('/api/v1/backups/local')
    assert create_resp.status_code == 201
    created = create_resp.json()
    filename = created['filename']
    assert filename.startswith('minhas_financas_backup_')
    assert filename.endswith('.zip')
    assert created['size_bytes'] > 0
    assert created['is_safety_backup'] is False
    assert (backups_dir / filename).is_file()

    second_resp = api_client.post('/api/v1/backups/local')
    assert second_resp.status_code == 201
    second_filename = second_resp.json()['filename']
    assert second_filename != filename

    # 3. GET /api/v1/backups/local
    list_resp = api_client.get('/api/v1/backups/local')
    assert list_resp.status_code == 200
    listed = list_resp.json()
    listed_names = [item['filename'] for item in listed]
    assert filename in listed_names
    assert second_filename in listed_names
    assert 'readme.txt' not in listed_names
    assert '.gitkeep' not in listed_names

    # Info reflects updated backup count
    info_after = api_client.get('/api/v1/backups/info').json()
    assert info_after['backups_count'] == 2

    # 4. GET /api/v1/backups/local/{filename}
    download_resp = api_client.get(f'/api/v1/backups/local/{filename}')
    assert download_resp.status_code == 200
    assert 'application/zip' in download_resp['Content-Type']
    downloaded_bytes = b''.join(download_resp.streaming_content)
    assert downloaded_bytes == (backups_dir / filename).read_bytes()

    # 5. GET /api/v1/backups/export
    export_resp = api_client.get('/api/v1/backups/export')
    assert export_resp.status_code == 200
    assert 'application/zip' in export_resp['Content-Type']
    assert 'attachment;' in export_resp['Content-Disposition']
    with zipfile.ZipFile(io.BytesIO(export_resp.content), 'r') as zf:
        names = set(zf.namelist())
        assert 'manifest.json' in names
        assert 'db.sqlite3' in names
        assert 'attachments/2026/nota.txt' in names
        manifest = json.loads(zf.read('manifest.json').decode('utf-8'))
        db_bytes = zf.read('db.sqlite3')
        expected_sha = hashlib.sha256(db_bytes).hexdigest()
        assert manifest['db_sha256'] == expected_sha
        assert manifest['db_size_bytes'] == len(db_bytes)
        assert manifest['attachments_count'] == 1
        assert zf.read('attachments/2026/nota.txt') == b'comprovante-teste-123'

    # 6. Path traversal and invalid filename rejections
    for bad_path in (
        '/api/v1/backups/local/../secret.zip',
        '/api/v1/backups/local/%2e%2e%2fsecret.zip',
        '/api/v1/backups/local/..secret.zip',
        '/api/v1/backups/local/not_a_zip.txt',
    ):
        resp_get = api_client.get(bad_path)
        assert resp_get.status_code in {400, 404}
        resp_del = api_client.delete(bad_path)
        assert resp_del.status_code in {400, 404}

    invalid_resp = api_client.get('/api/v1/backups/local/..secret.zip')
    assert invalid_resp.status_code == 400
    assert invalid_resp.json()['code'] == 'INVALID_BACKUP_FILENAME'

    missing_resp = api_client.get('/api/v1/backups/local/does_not_exist.zip')
    assert missing_resp.status_code == 404
    assert missing_resp.json()['code'] == 'BACKUP_NOT_FOUND'

    # 7. DELETE /api/v1/backups/local/{filename} -> 204
    delete_resp = api_client.delete(f'/api/v1/backups/local/{filename}')
    assert delete_resp.status_code == 204
    assert not (backups_dir / filename).exists()
    remaining_names = [
        item['filename']
        for item in api_client.get('/api/v1/backups/local').json()
    ]
    assert filename not in remaining_names
    assert second_filename in remaining_names

    # Deleting again returns 404
    delete_again = api_client.delete(f'/api/v1/backups/local/{filename}')
    assert delete_again.status_code == 404


@pytest.mark.django_db(transaction=True)
def test_full_wal_roundtrip_backup_and_restore_local_and_upload(
    api_client: Client,
    wal_file_database: dict[str, Path],
) -> None:
    db_path = wal_file_database['db_path']
    backups_dir = wal_file_database['backups_dir']
    attachments_dir = wal_file_database['attachments_dir']

    # Confirm real SQLite file in WAL mode
    with connection.cursor() as cursor:
        journal_mode = cursor.execute('PRAGMA journal_mode;').fetchone()[0]
    assert str(journal_mode).lower() == 'wal'

    # Populate original domain data + physical attachment + .gitkeep
    (attachments_dir / '.gitkeep').write_text('', encoding='utf-8')
    profile = Profile.objects.create(
        name='Perfil Backup WAL',
        icon='wallet',
        color='#2563EB',
        is_default=False,
        is_archived=False,
    )
    account = Account.objects.create(
        profile=profile,
        name='Conta Principal WAL',
        account_type=AccountType.CHECKING,
        initial_balance_cents=150000,
    )
    rel_attachment = 'receipts/comprovante_wal.bin'
    attachment_bytes = b'\x89PNG\r\n\x1a\nWAL-BACKUP-EXACT-BYTES-0123456789'
    attachment_file = attachments_dir / rel_attachment
    attachment_file.parent.mkdir(parents=True, exist_ok=True)
    attachment_file.write_bytes(attachment_bytes)

    tx = Transaction.objects.create(
        profile=profile,
        type=TransactionType.EXPENSE,
        description='Aluguel Original WAL',
        amount_cents=250000,
        date_transaction=date(2026, 6, 10),
        date_due=date(2026, 6, 10),
        date_effective=date(2026, 6, 10),
        is_effective=True,
        account=account,
        attachment_path=rel_attachment,
    )

    # Check /info reports real SQLite file size and attachment count
    info_resp = api_client.get('/api/v1/backups/info')
    assert info_resp.status_code == 200
    info_payload = info_resp.json()
    assert info_payload['database_path'] == str(db_path.resolve())
    assert info_payload['database_size_bytes'] > 0
    assert info_payload['attachments_count'] == 1
    assert info_payload['backups_count'] == 0

    # Create local backup and also export a stream copy for upload restore
    local_resp = api_client.post('/api/v1/backups/local')
    assert local_resp.status_code == 201
    backup_filename = local_resp.json()['filename']

    export_resp = api_client.get('/api/v1/backups/export')
    assert export_resp.status_code == 200
    exported_zip_bytes = export_resp.content

    # Mutate database and attachments destructively
    tx.description = 'Alterado Antes do Restore'
    tx.amount_cents = 999999
    tx.save()
    Transaction.objects.create(
        profile=profile,
        type=TransactionType.INCOME,
        description='Lançamento Extra Indesejado',
        amount_cents=50000,
        date_transaction=date(2026, 6, 15),
        date_due=date(2026, 6, 15),
        is_effective=False,
        account=account,
    )
    attachment_file.unlink()
    stale_attachment = attachments_dir / 'stale' / 'lixo.txt'
    stale_attachment.parent.mkdir(parents=True, exist_ok=True)
    stale_attachment.write_bytes(b'arquivo-que-deve-sumir')

    assert Transaction.objects.filter(profile=profile).count() == 2
    assert not attachment_file.exists()

    # 1. Restore from local backup endpoint
    restore_local_resp = api_client.post(
        f'/api/v1/backups/local/{backup_filename}/restore'
    )
    assert restore_local_resp.status_code == 200
    restore_local_data = restore_local_resp.json()
    assert restore_local_data['status'] == 'restored'
    assert restore_local_data['restored_attachments_count'] == 1
    safety_name_1 = restore_local_data['safety_backup_filename']
    assert safety_name_1.startswith('pre_restore_')
    assert safety_name_1.endswith('.zip')
    assert (backups_dir / safety_name_1).is_file()

    # Verify original DB state and exact attachment bytes returned 100% intact
    restored_profile = Profile.objects.get(name='Perfil Backup WAL')
    restored_account = Account.objects.get(
        profile=restored_profile,
        name='Conta Principal WAL',
    )
    restored_txs = list(Transaction.objects.filter(profile=restored_profile))
    assert len(restored_txs) == 1
    assert restored_txs[0].description == 'Aluguel Original WAL'
    assert restored_txs[0].amount_cents == 250000
    assert restored_txs[0].account_id == restored_account.id
    assert restored_txs[0].attachment_path == rel_attachment

    assert attachment_file.is_file()
    assert attachment_file.read_bytes() == attachment_bytes
    assert not stale_attachment.exists()
    assert (attachments_dir / '.gitkeep').is_file()

    # Confirm safety backup is listed with is_safety_backup == True
    local_list = api_client.get('/api/v1/backups/local').json()
    safety_items = [
        item for item in local_list if item['filename'] == safety_name_1
    ]
    assert len(safety_items) == 1
    assert safety_items[0]['is_safety_backup'] is True

    # Mutate again before testing multipart upload restore
    Transaction.objects.filter(profile=restored_profile).delete()
    Account.objects.filter(profile=restored_profile).delete()
    restored_profile.delete()
    attachment_file.write_bytes(b'corrompido')
    assert not Profile.objects.filter(name='Perfil Backup WAL').exists()

    # 2. Restore via multipart upload POST /api/v1/backups/restore
    upload = SimpleUploadedFile(
        'backup_upload.zip',
        exported_zip_bytes,
        content_type='application/zip',
    )
    restore_upload_resp = api_client.post(
        '/api/v1/backups/restore',
        data={'file': upload},
    )
    assert restore_upload_resp.status_code == 200
    restore_upload_data = restore_upload_resp.json()
    assert restore_upload_data['status'] == 'restored'
    assert restore_upload_data['restored_attachments_count'] == 1
    safety_name_2 = restore_upload_data['safety_backup_filename']
    assert safety_name_2.startswith('pre_restore_')
    assert (backups_dir / safety_name_2).is_file()

    # Verify original records and attachment bytes are back 100% intact
    reloaded_profile = Profile.objects.get(name='Perfil Backup WAL')
    reloaded_tx = Transaction.objects.get(profile=reloaded_profile)
    assert reloaded_tx.description == 'Aluguel Original WAL'
    assert reloaded_tx.amount_cents == 250000
    assert attachment_file.read_bytes() == attachment_bytes

    local_list_after = api_client.get('/api/v1/backups/local').json()
    safety_map = {
        item['filename']: item['is_safety_backup'] for item in local_list_after
    }
    assert safety_map[safety_name_1] is True
    assert safety_map[safety_name_2] is True
    assert safety_map[backup_filename] is False


@pytest.mark.django_db
def test_restore_security_validations(
    api_client: Client,
    isolated_backup_dirs: tuple[Path, Path],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    backups_dir, _ = isolated_backup_dirs
    valid_db_bytes = _make_valid_sqlite_bytes(tmp_path, marker='sec')
    valid_sha = hashlib.sha256(valid_db_bytes).hexdigest()

    # 1. Wrong file extension (.txt)
    non_zip_ext = SimpleUploadedFile(
        'not_backup.txt',
        b'plain text content',
        content_type='text/plain',
    )
    resp = api_client.post(
        '/api/v1/backups/restore',
        data={'file': non_zip_ext},
    )
    assert resp.status_code == 400
    assert resp.json()['code'] == 'INVALID_BACKUP_ARCHIVE'

    # 2. Fake .zip (non-zip binary content)
    fake_zip = SimpleUploadedFile(
        'fake.zip',
        b'this is definitely not a zip archive',
        content_type='application/zip',
    )
    resp = api_client.post('/api/v1/backups/restore', data={'file': fake_zip})
    assert resp.status_code == 400
    assert resp.json()['code'] == 'INVALID_BACKUP_ARCHIVE'

    # 3. Empty .zip file
    empty_zip = SimpleUploadedFile(
        'empty.zip',
        b'',
        content_type='application/zip',
    )
    resp = api_client.post('/api/v1/backups/restore', data={'file': empty_zip})
    assert resp.status_code == 400
    assert resp.json()['code'] == 'INVALID_BACKUP_ARCHIVE'

    # 4. Zip Slip path traversal (../../evil.txt)
    zip_slip_bytes = _build_zip_bytes(
        {
            'db.sqlite3': valid_db_bytes,
            '../../evil.txt': b'pwned',
        }
    )
    resp = api_client.post(
        '/api/v1/backups/restore',
        data={
            'file': SimpleUploadedFile(
                'zipslip.zip',
                zip_slip_bytes,
                content_type='application/zip',
            )
        },
    )
    assert resp.status_code == 400
    assert resp.json()['code'] == 'INVALID_BACKUP_ARCHIVE'

    # 5. Symlink inside zip archive
    symlink_zip = _build_zip_bytes(
        {'db.sqlite3': valid_db_bytes},
        symlink_entries={'attachments/link.txt': '/etc/passwd'},
    )
    resp = api_client.post(
        '/api/v1/backups/restore',
        data={
            'file': SimpleUploadedFile(
                'symlink.zip',
                symlink_zip,
                content_type='application/zip',
            )
        },
    )
    assert resp.status_code == 400
    assert resp.json()['code'] == 'INVALID_BACKUP_ARCHIVE'

    # 6. Disallowed top-level entry and absolute path entry
    for bad_entries in (
        {'db.sqlite3': valid_db_bytes, 'unexpected.txt': b'nope'},
        {'db.sqlite3': valid_db_bytes, '/etc/passwd': b'nope'},
        {'manifest.json': json.dumps({'db_sha256': valid_sha})},
        {'db.sqlite3': valid_db_bytes, 'manifest.json': '{invalid json'},
        {'db.sqlite3': valid_db_bytes, 'manifest.json': '["not-a-dict"]'},
    ):
        payload = _build_zip_bytes(bad_entries)
        resp = api_client.post(
            '/api/v1/backups/restore',
            data={
                'file': SimpleUploadedFile(
                    'bad.zip',
                    payload,
                    content_type='application/zip',
                )
            },
        )
        assert resp.status_code == 400
        assert resp.json()['code'] == 'INVALID_BACKUP_ARCHIVE'

    # 7. Tampered db_sha256 in manifest.json -> BACKUP_CHECKSUM_MISMATCH
    tampered_manifest = json.dumps(
        {
            'app_version': '0.1.0',
            'db_sha256': '0' * 64,
        }
    )
    tampered_zip = _build_zip_bytes(
        {
            'manifest.json': tampered_manifest,
            'db.sqlite3': valid_db_bytes,
        }
    )
    resp = api_client.post(
        '/api/v1/backups/restore',
        data={
            'file': SimpleUploadedFile(
                'tampered.zip',
                tampered_zip,
                content_type='application/zip',
            )
        },
    )
    assert resp.status_code == 400
    assert resp.json()['code'] == 'BACKUP_CHECKSUM_MISMATCH'

    # 8. Corrupted db.sqlite3 (invalid SQLite header) -> CORRUPT_DATABASE
    bad_header_db = b'NOT A SQLITE FILE AT ALL' * 100
    bad_header_zip = _build_zip_bytes({'db.sqlite3': bad_header_db})
    resp = api_client.post(
        '/api/v1/backups/restore',
        data={
            'file': SimpleUploadedFile(
                'bad_header.zip',
                bad_header_zip,
                content_type='application/zip',
            )
        },
    )
    assert resp.status_code == 400
    assert resp.json()['code'] == 'CORRUPT_DATABASE'

    # 9. Corrupted db.sqlite3 (valid SQLite header + garbage pages)
    corrupt_pages_db = bytearray(valid_db_bytes)
    for idx in range(100, len(corrupt_pages_db)):
        corrupt_pages_db[idx] = 0xFF
    corrupt_pages_zip = _build_zip_bytes(
        {'db.sqlite3': bytes(corrupt_pages_db)}
    )
    resp = api_client.post(
        '/api/v1/backups/restore',
        data={
            'file': SimpleUploadedFile(
                'corrupt_pages.zip',
                corrupt_pages_zip,
                content_type='application/zip',
            )
        },
    )
    assert resp.status_code == 400
    assert resp.json()['code'] == 'CORRUPT_DATABASE'

    # 10. Oversized upload -> BACKUP_TOO_LARGE
    monkeypatch.setattr(backup_services, 'MAX_BACKUP_SIZE_BYTES', 32)
    oversized_zip = _build_zip_bytes({'db.sqlite3': valid_db_bytes})
    resp = api_client.post(
        '/api/v1/backups/restore',
        data={
            'file': SimpleUploadedFile(
                'too_big.zip',
                oversized_zip,
                content_type='application/zip',
            )
        },
    )
    assert resp.status_code == 400
    assert resp.json()['code'] == 'BACKUP_TOO_LARGE'

    # Failed restores must never create safety backups
    assert list(backups_dir.glob('pre_restore_*.zip')) == []


def test_resolve_desktop_port_free_healthy_and_non_http_fallback() -> None:
    from desktop import find_free_port, resolve_desktop_port

    # 1. Free port -> returns (port, False)
    free_port = find_free_port('127.0.0.1')
    resolved_port, already_running = resolve_desktop_port(
        '127.0.0.1',
        free_port,
    )
    assert resolved_port == free_port
    assert already_running is False

    # 2. Healthy instance answering /api/v1/health -> returns (port, True)
    class _HealthHandler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            if self.path == '/api/v1/health':
                body = json.dumps({'status': 'ok'}).encode('utf-8')
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            self.send_response(404)
            self.end_headers()

        def log_message(self, format: str, *args) -> None:
            return

    http_server = ThreadingHTTPServer(('127.0.0.1', 0), _HealthHandler)
    healthy_port = int(http_server.server_address[1])
    http_thread = threading.Thread(
        target=http_server.serve_forever,
        daemon=True,
    )
    http_thread.start()
    try:
        resolved_port, already_running = resolve_desktop_port(
            '127.0.0.1',
            healthy_port,
        )
        assert resolved_port == healthy_port
        assert already_running is True
    finally:
        http_server.shutdown()
        http_server.server_close()
        http_thread.join(timeout=2.0)

    # 3. Port occupied by non-HTTP TCP socket -> falls back to different port
    stop_event = threading.Event()
    raw_sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    raw_sock.bind(('127.0.0.1', 0))
    occupied_port = int(raw_sock.getsockname()[1])
    raw_sock.listen(5)
    raw_sock.settimeout(0.2)

    def _reject_non_http() -> None:
        while not stop_event.is_set():
            try:
                client_sock, _ = raw_sock.accept()
            except TimeoutError:
                continue
            except OSError:
                break
            with client_sock:
                client_sock.sendall(b'NOT_AN_HTTP_RESPONSE\r\n')

    sock_thread = threading.Thread(target=_reject_non_http, daemon=True)
    sock_thread.start()
    try:
        fallback_port, already_running = resolve_desktop_port(
            '127.0.0.1',
            occupied_port,
        )
        assert already_running is False
        assert fallback_port != occupied_port
        assert fallback_port > 0
    finally:
        stop_event.set()
        raw_sock.close()
        sock_thread.join(timeout=2.0)
