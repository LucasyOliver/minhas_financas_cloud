import hashlib
import hmac
import json
import logging
import os
import re
import shutil
import socket
import sqlite3
import tempfile
import zipfile
from contextlib import closing
from datetime import datetime
from datetime import timezone as dt_timezone
from pathlib import Path, PurePosixPath, PureWindowsPath
from typing import Any
from uuid import uuid4

from core.exceptions import DomainError
from django.conf import settings
from django.core.management import call_command
from django.db import connection, connections
from ninja import UploadedFile

from apps.backups.schemas import (
    BackupInfoOut,
    LocalBackupOut,
    RestoreBackupOut,
)

MAX_BACKUP_SIZE_BYTES = 200 * 1024 * 1024  # 200 MB
MAX_UNCOMPRESSED_SIZE_BYTES = 1024 * 1024 * 1024  # 1 GB
SQLITE_HEADER = b'SQLite format 3\x00'
_HASH_CHUNK_SIZE = 65536
_SAFE_FILENAME_RE = re.compile(r'^[A-Za-z0-9._-]+$')
_SAFE_PREFIX_RE = re.compile(r'[^A-Za-z0-9_-]+')
_SAFETY_BACKUP_PREFIX = 'pre_restore_'
_TIMESTAMP_FORMAT = '%Y%m%d_%H%M%S'

logger = logging.getLogger(__name__)


def _is_memory_db_name(db_name: str | Path | None) -> bool:
    if db_name is None:
        return False
    raw = str(db_name)
    return (
        raw == ':memory:'
        or raw.startswith('file:memorydb')
        or 'mode=memory' in raw
    )


def _resolve_database_target() -> tuple[Path | None, bool]:
    conn_name = connection.settings_dict.get('NAME')
    settings_db_path = getattr(settings, 'DATABASE_PATH', None)

    if _is_memory_db_name(conn_name) or _is_memory_db_name(settings_db_path):
        return None, True

    if conn_name:
        return Path(conn_name).resolve(), False

    if settings_db_path:
        return Path(settings_db_path).resolve(), False

    return Path(settings.DATABASES['default']['NAME']).resolve(), False


def _get_attachments_dir() -> Path:
    attachments_dir = Path(settings.ATTACHMENTS_DIR).resolve()
    attachments_dir.mkdir(parents=True, exist_ok=True)
    return attachments_dir


def _get_backups_dir() -> Path:
    backups_dir = Path(settings.BACKUPS_DIR).resolve()
    backups_dir.mkdir(parents=True, exist_ok=True)
    return backups_dir


def _iter_attachment_files(attachments_dir: Path) -> list[Path]:
    files = [
        path
        for path in attachments_dir.rglob('*')
        if path.is_file() and path.name != '.gitkeep'
    ]
    files.sort(key=lambda item: item.relative_to(attachments_dir).as_posix())
    return files


def _iter_local_backup_files(backups_dir: Path) -> list[Path]:
    files = [
        path
        for path in backups_dir.iterdir()
        if path.is_file() and path.suffix.lower() == '.zip'
    ]
    files.sort(
        key=lambda item: (item.stat().st_mtime_ns, item.name),
        reverse=True,
    )
    return files


def _build_local_backup_out(backup_path: Path) -> LocalBackupOut:
    stat = backup_path.stat()
    return LocalBackupOut(
        filename=backup_path.name,
        size_bytes=stat.st_size,
        created_at=datetime.fromtimestamp(stat.st_mtime, tz=dt_timezone.utc),
        is_safety_backup=backup_path.name.startswith(_SAFETY_BACKUP_PREFIX),
    )


def _compute_sha256(file_path: Path) -> str:
    digest = hashlib.sha256()
    with file_path.open('rb') as handle:
        while chunk := handle.read(_HASH_CHUNK_SIZE):
            digest.update(chunk)
    return digest.hexdigest()


def _sanitize_prefix(prefix: str) -> str:
    cleaned = _SAFE_PREFIX_RE.sub('_', prefix.strip()).strip('_')
    return cleaned or 'minhas_financas_backup'


def _resolve_device_name(device_name: str | None = None) -> str:
    if device_name and device_name.strip():
        return device_name.strip()
    try:
        from apps.backups.sync import get_device_name

        resolved = get_device_name()
        if resolved and resolved.strip():
            return resolved.strip()
    except Exception:
        logger.debug(
            'Não foi possível obter device_name do sync; usando hostname.',
            exc_info=True,
        )
    return socket.gethostname().strip() or 'Desktop'


def generate_backup_filename(
    prefix: str = 'minhas_financas_backup',
    backups_dir: Path | None = None,
) -> str:
    safe_prefix = _sanitize_prefix(prefix)
    stamp = datetime.now(dt_timezone.utc).strftime(_TIMESTAMP_FORMAT)
    base_name = f'{safe_prefix}_{stamp}'
    candidate = f'{base_name}.zip'
    if backups_dir is None:
        return candidate

    counter = 1
    while (backups_dir / candidate).exists():
        candidate = f'{base_name}_{counter}.zip'
        counter += 1
    return candidate


def _generate_backup_filename(
    prefix: str = 'minhas_financas_backup',
    backups_dir: Path | None = None,
) -> str:
    return generate_backup_filename(prefix=prefix, backups_dir=backups_dir)


def _snapshot_database_to_file(dest_path: Path) -> None:
    db_path, is_memory = _resolve_database_target()

    if is_memory:
        connection.ensure_connection()
        raw_conn = connection.connection
        with closing(sqlite3.connect(str(dest_path))) as dest_conn:
            if raw_conn.in_transaction:
                dump_sql = '\n'.join(raw_conn.iterdump())
                dest_conn.executescript(dump_sql)
                dest_conn.commit()
            else:
                raw_conn.backup(dest_conn)
        return

    if db_path is None or not db_path.is_file():
        raise DomainError(
            detail='Arquivo do banco de dados não encontrado para backup.',
            code='DATABASE_NOT_FOUND',
            status_code=500,
        )

    with (
        closing(sqlite3.connect(str(db_path))) as source_conn,
        closing(sqlite3.connect(str(dest_path))) as dest_conn,
    ):
        source_conn.backup(dest_conn)


def compute_current_db_sha256() -> str:
    with tempfile.TemporaryDirectory(prefix='mf_hash_') as tmp_dir_name:
        db_snapshot_path = Path(tmp_dir_name) / 'db.sqlite3'
        _snapshot_database_to_file(db_snapshot_path)
        return _compute_sha256(db_snapshot_path)


def build_backup_zip_to_path(
    dest_zip: Path,
    device_name: str | None = None,
) -> dict[str, Any]:
    attachments_dir = _get_attachments_dir()
    attachment_files = _iter_attachment_files(attachments_dir)
    resolved_device_name = _resolve_device_name(device_name)

    with tempfile.TemporaryDirectory(prefix='mf_backup_') as tmp_dir_name:
        tmp_dir = Path(tmp_dir_name)
        db_snapshot_path = tmp_dir / 'db.sqlite3'
        _snapshot_database_to_file(db_snapshot_path)

        db_sha256 = _compute_sha256(db_snapshot_path)
        db_size_bytes = db_snapshot_path.stat().st_size

        manifest: dict[str, Any] = {
            'app_version': getattr(settings, 'APP_VERSION', '0.1.0'),
            'created_at': datetime.now(dt_timezone.utc).isoformat(),
            'device_name': resolved_device_name,
            'db_sha256': db_sha256,
            'db_size_bytes': db_size_bytes,
            'attachments_count': len(attachment_files),
        }

        dest_zip.parent.mkdir(parents=True, exist_ok=True)
        staging_zip = dest_zip.parent / f'.{dest_zip.name}.{uuid4().hex}.tmp'
        try:
            with zipfile.ZipFile(
                staging_zip,
                mode='w',
                compression=zipfile.ZIP_DEFLATED,
            ) as zf:
                zf.writestr(
                    'manifest.json',
                    json.dumps(manifest, indent=2, ensure_ascii=False),
                )
                zf.write(db_snapshot_path, arcname='db.sqlite3')
                for file_path in attachment_files:
                    rel_posix = file_path.relative_to(
                        attachments_dir
                    ).as_posix()
                    zf.write(file_path, arcname=f'attachments/{rel_posix}')
            os.replace(staging_zip, dest_zip)
        except Exception:
            staging_zip.unlink(missing_ok=True)
            raise

        manifest['size_bytes'] = dest_zip.stat().st_size
        return manifest


def _build_backup_zip(
    target_zip_path: Path,
    device_name: str | None = None,
) -> dict[str, Any]:
    return build_backup_zip_to_path(target_zip_path, device_name=device_name)


def get_backup_info() -> BackupInfoOut:
    db_path, is_memory = _resolve_database_target()
    attachments_dir = _get_attachments_dir()
    backups_dir = _get_backups_dir()

    if is_memory or db_path is None:
        database_path_str = ':memory:'
        database_size_bytes = 0
    else:
        database_path_str = str(db_path)
        database_size_bytes = (
            db_path.stat().st_size if db_path.is_file() else 0
        )

    return BackupInfoOut(
        database_path=database_path_str,
        attachments_dir=str(attachments_dir),
        backups_dir=str(backups_dir),
        database_size_bytes=database_size_bytes,
        attachments_count=len(_iter_attachment_files(attachments_dir)),
        backups_count=len(_iter_local_backup_files(backups_dir)),
    )


def export_backup_stream() -> tuple[bytes, str]:
    filename = _generate_backup_filename(prefix='minhas_financas_backup')
    with tempfile.TemporaryDirectory(prefix='mf_export_') as tmp_dir_name:
        zip_path = Path(tmp_dir_name) / filename
        _build_backup_zip(zip_path)
        return zip_path.read_bytes(), filename


def create_local_backup(
    prefix: str = 'minhas_financas_backup',
) -> LocalBackupOut:
    backups_dir = _get_backups_dir()
    filename = _generate_backup_filename(
        prefix=prefix,
        backups_dir=backups_dir,
    )
    target_path = backups_dir / filename
    _build_backup_zip(target_path)
    return _build_local_backup_out(target_path)


def list_local_backups() -> list[LocalBackupOut]:
    backups_dir = _get_backups_dir()
    return [
        _build_local_backup_out(path)
        for path in _iter_local_backup_files(backups_dir)
    ]


def get_local_backup_path(filename: str) -> Path:
    if (
        not filename
        or Path(filename).name != filename
        or '/' in filename
        or '\\' in filename
        or '..' in filename
        or not filename.endswith('.zip')
        or not _SAFE_FILENAME_RE.match(filename)
    ):
        raise DomainError(
            detail='Nome de arquivo de backup inválido.',
            code='INVALID_BACKUP_FILENAME',
            status_code=400,
        )

    backups_dir = _get_backups_dir()
    candidate = (backups_dir / filename).resolve()
    if not candidate.is_relative_to(backups_dir) or candidate == backups_dir:
        raise DomainError(
            detail='Caminho de arquivo de backup inválido.',
            code='INVALID_BACKUP_FILENAME',
            status_code=400,
        )

    if not candidate.is_file():
        raise DomainError(
            detail='Arquivo de backup não encontrado.',
            code='BACKUP_NOT_FOUND',
            status_code=404,
        )
    return candidate


def delete_local_backup(filename: str) -> None:
    backup_path = get_local_backup_path(filename)
    backup_path.unlink()


def _validate_zip_member(info: zipfile.ZipInfo) -> PurePosixPath:
    raw_name = info.filename
    if (
        not raw_name
        or '\x00' in raw_name
        or raw_name.startswith(('/', '\\'))
        or '\\' in raw_name
        or PureWindowsPath(raw_name).is_absolute()
    ):
        raise DomainError(
            detail='Arquivo de backup contém caminhos inválidos.',
            code='INVALID_BACKUP_ARCHIVE',
            status_code=400,
        )

    is_symlink = ((info.external_attr >> 16) & 0o170000) == 0o120000
    if is_symlink:
        raise DomainError(
            detail='Arquivo de backup não pode conter links simbólicos.',
            code='INVALID_BACKUP_ARCHIVE',
            status_code=400,
        )

    normalized_raw = raw_name.rstrip('/')
    if not normalized_raw:
        raise DomainError(
            detail='Arquivo de backup contém entradas inválidas.',
            code='INVALID_BACKUP_ARCHIVE',
            status_code=400,
        )

    posix_path = PurePosixPath(normalized_raw)
    parts = posix_path.parts
    if not parts or any(part in {'', '.', '..'} for part in parts):
        raise DomainError(
            detail='Arquivo de backup contém tentativa de path traversal.',
            code='INVALID_BACKUP_ARCHIVE',
            status_code=400,
        )

    if ':' in parts[0]:
        raise DomainError(
            detail='Arquivo de backup contém caminhos absolutos inválidos.',
            code='INVALID_BACKUP_ARCHIVE',
            status_code=400,
        )

    if parts == ('manifest.json',) or parts == ('db.sqlite3',):
        if info.is_dir():
            raise DomainError(
                detail='Estrutura interna do backup é inválida.',
                code='INVALID_BACKUP_ARCHIVE',
                status_code=400,
            )
        return posix_path

    if parts[0] == 'attachments':
        if len(parts) == 1 and not info.is_dir():
            raise DomainError(
                detail='Estrutura interna de anexos no backup é inválida.',
                code='INVALID_BACKUP_ARCHIVE',
                status_code=400,
            )
        return posix_path

    raise DomainError(
        detail=(
            f'Arquivo de backup contém entrada não permitida: {raw_name}.'
        ),
        code='INVALID_BACKUP_ARCHIVE',
        status_code=400,
    )


def _extract_and_validate_backup(
    zip_path: Path,
    extract_dir: Path,
) -> Path:
    if not zip_path.is_file():
        raise DomainError(
            detail='Arquivo de backup não encontrado.',
            code='BACKUP_NOT_FOUND',
            status_code=404,
        )

    if zip_path.suffix.lower() != '.zip':
        raise DomainError(
            detail='Envie um arquivo de backup com extensão .zip.',
            code='INVALID_BACKUP_ARCHIVE',
            status_code=400,
        )

    if zip_path.stat().st_size > MAX_BACKUP_SIZE_BYTES:
        raise DomainError(
            detail='O arquivo de backup excede o limite máximo de 200 MB.',
            code='BACKUP_TOO_LARGE',
            status_code=400,
        )

    if not zipfile.is_zipfile(zip_path):
        raise DomainError(
            detail='O arquivo enviado não é um arquivo .zip válido.',
            code='INVALID_BACKUP_ARCHIVE',
            status_code=400,
        )

    extract_root = extract_dir.resolve()
    try:
        with zipfile.ZipFile(zip_path, 'r') as zf:
            infos = zf.infolist()
            validated_members: list[tuple[zipfile.ZipInfo, PurePosixPath]] = []
            total_uncompressed = 0

            for info in infos:
                rel_posix = _validate_zip_member(info)
                total_uncompressed += max(0, info.file_size)
                if total_uncompressed > MAX_UNCOMPRESSED_SIZE_BYTES:
                    raise DomainError(
                        detail=(
                            'O conteúdo descompactado do backup excede '
                            'o limite permitido.'
                        ),
                        code='BACKUP_TOO_LARGE',
                        status_code=400,
                    )
                validated_members.append((info, rel_posix))

            for info, rel_posix in validated_members:
                target_path = (extract_root / Path(*rel_posix.parts)).resolve()
                if not target_path.is_relative_to(extract_root):
                    raise DomainError(
                        detail=(
                            'Arquivo de backup contém tentativa de '
                            'path traversal.'
                        ),
                        code='INVALID_BACKUP_ARCHIVE',
                        status_code=400,
                    )
                if info.is_dir():
                    target_path.mkdir(parents=True, exist_ok=True)
                    continue
                target_path.parent.mkdir(parents=True, exist_ok=True)
                with (
                    zf.open(info, 'r') as src_handle,
                    target_path.open('wb') as dst_handle,
                ):
                    shutil.copyfileobj(src_handle, dst_handle)
    except DomainError:
        raise
    except (zipfile.BadZipFile, OSError) as exc:
        raise DomainError(
            detail='Não foi possível ler o arquivo de backup .zip.',
            code='INVALID_BACKUP_ARCHIVE',
            status_code=400,
        ) from exc

    extracted_db_path = extract_root / 'db.sqlite3'
    if (
        not extracted_db_path.is_file()
        or extracted_db_path.stat().st_size == 0
    ):
        raise DomainError(
            detail='O backup não contém um arquivo db.sqlite3 válido.',
            code='INVALID_BACKUP_ARCHIVE',
            status_code=400,
        )

    with extracted_db_path.open('rb') as db_handle:
        header = db_handle.read(len(SQLITE_HEADER))
    if header != SQLITE_HEADER:
        raise DomainError(
            detail='O arquivo db.sqlite3 no backup não é um banco SQLite.',
            code='CORRUPT_DATABASE',
            status_code=400,
        )

    manifest_path = extract_root / 'manifest.json'
    if manifest_path.is_file():
        try:
            manifest_data = json.loads(manifest_path.read_text('utf-8'))
        except (ValueError, OSError) as exc:
            raise DomainError(
                detail='O arquivo manifest.json do backup é inválido.',
                code='INVALID_BACKUP_ARCHIVE',
                status_code=400,
            ) from exc

        if not isinstance(manifest_data, dict):
            raise DomainError(
                detail='O arquivo manifest.json do backup é inválido.',
                code='INVALID_BACKUP_ARCHIVE',
                status_code=400,
            )

        expected_sha256 = manifest_data.get('db_sha256')
        if expected_sha256 is not None:
            actual_sha256 = _compute_sha256(extracted_db_path)
            if not isinstance(expected_sha256, str) or not hmac.compare_digest(
                actual_sha256.lower(),
                expected_sha256.strip().lower(),
            ):
                raise DomainError(
                    detail=(
                        'A verificação de integridade (SHA-256) do banco '
                        'de dados falhou.'
                    ),
                    code='BACKUP_CHECKSUM_MISMATCH',
                    status_code=400,
                )

    try:
        with closing(sqlite3.connect(str(extracted_db_path))) as check_conn:
            rows = check_conn.execute('PRAGMA integrity_check;').fetchall()
    except sqlite3.DatabaseError as exc:
        raise DomainError(
            detail='O banco de dados contido no backup está corrompido.',
            code='CORRUPT_DATABASE',
            status_code=400,
        ) from exc

    if len(rows) != 1 or str(rows[0][0]).lower() != 'ok':
        raise DomainError(
            detail='O banco de dados contido no backup falhou na verificação.',
            code='CORRUPT_DATABASE',
            status_code=400,
        )

    return extracted_db_path


def _restore_database_file(extracted_db_path: Path) -> bool:
    db_path, is_memory = _resolve_database_target()

    if is_memory:
        connection.ensure_connection()
        raw_conn = connection.connection
        if raw_conn.in_transaction:
            raw_conn.rollback()
        with closing(sqlite3.connect(str(extracted_db_path))) as src_conn:
            src_conn.backup(raw_conn)
        with connection.cursor() as cursor:
            cursor.execute('PRAGMA foreign_keys = ON;')
        return True

    if db_path is None:
        raise DomainError(
            detail='Caminho do banco de dados não configurado.',
            code='DATABASE_NOT_FOUND',
            status_code=500,
        )

    connections.close_all()

    wal_path = Path(f'{db_path}-wal')
    shm_path = Path(f'{db_path}-shm')
    wal_path.unlink(missing_ok=True)
    shm_path.unlink(missing_ok=True)

    db_path.parent.mkdir(parents=True, exist_ok=True)
    staging_db = db_path.parent / f'.{db_path.name}.restore_{uuid4().hex}'
    try:
        shutil.copy2(extracted_db_path, staging_db)
        wal_path.unlink(missing_ok=True)
        shm_path.unlink(missing_ok=True)
        os.replace(staging_db, db_path)
    finally:
        staging_db.unlink(missing_ok=True)

    return False


def _restore_attachments(extract_dir: Path) -> int:
    attachments_dir = _get_attachments_dir()

    for entry in list(attachments_dir.iterdir()):
        if entry.name == '.gitkeep':
            continue
        if entry.is_dir() and not entry.is_symlink():
            shutil.rmtree(entry)
        else:
            entry.unlink(missing_ok=True)

    restored_count = 0
    extracted_attachments_dir = extract_dir / 'attachments'
    if extracted_attachments_dir.is_dir():
        for src_file in sorted(extracted_attachments_dir.rglob('*')):
            if not src_file.is_file() or src_file.name == '.gitkeep':
                continue
            rel_path = src_file.relative_to(extracted_attachments_dir)
            dest_file = (attachments_dir / rel_path).resolve()
            if not dest_file.is_relative_to(attachments_dir):
                continue
            dest_file.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src_file, dest_file)
            restored_count += 1

    return restored_count


def restore_backup_from_zip_path(zip_path: Path) -> RestoreBackupOut:
    with tempfile.TemporaryDirectory(prefix='mf_restore_') as tmp_dir_name:
        extract_dir = Path(tmp_dir_name)
        extracted_db_path = _extract_and_validate_backup(zip_path, extract_dir)

        safety_backup = create_local_backup(prefix='pre_restore')

        is_memory = _restore_database_file(extracted_db_path)
        restored_attachments_count = _restore_attachments(extract_dir)

        if not is_memory:
            call_command('migrate', interactive=False, verbosity=0)

        return RestoreBackupOut(
            status='restored',
            safety_backup_filename=safety_backup.filename,
            restored_attachments_count=restored_attachments_count,
            restored_at=datetime.now(dt_timezone.utc),
        )


def restore_backup_from_upload(
    uploaded_file: UploadedFile,
) -> RestoreBackupOut:
    raw_name = getattr(uploaded_file, 'name', '') or ''
    if Path(raw_name).suffix.lower() != '.zip':
        raise DomainError(
            detail='Envie um arquivo de backup com extensão .zip.',
            code='INVALID_BACKUP_ARCHIVE',
            status_code=400,
        )

    declared_size = getattr(uploaded_file, 'size', None)
    if declared_size is not None and declared_size > MAX_BACKUP_SIZE_BYTES:
        raise DomainError(
            detail='O arquivo de backup excede o limite máximo de 200 MB.',
            code='BACKUP_TOO_LARGE',
            status_code=400,
        )

    with tempfile.TemporaryDirectory(prefix='mf_upload_') as tmp_dir_name:
        temp_zip_path = Path(tmp_dir_name) / 'uploaded_backup.zip'
        written_bytes = 0
        with temp_zip_path.open('wb') as dest:
            for chunk in uploaded_file.chunks():
                written_bytes += len(chunk)
                if written_bytes > MAX_BACKUP_SIZE_BYTES:
                    raise DomainError(
                        detail=(
                            'O arquivo de backup excede o limite máximo '
                            'de 200 MB.'
                        ),
                        code='BACKUP_TOO_LARGE',
                        status_code=400,
                    )
                dest.write(chunk)

        if written_bytes == 0:
            raise DomainError(
                detail='O arquivo de backup está vazio.',
                code='INVALID_BACKUP_ARCHIVE',
                status_code=400,
            )

        return restore_backup_from_zip_path(temp_zip_path)
