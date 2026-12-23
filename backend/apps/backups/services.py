import hashlib
import hmac
import json
import logging
import mimetypes
import os
import re
import shutil
import socket
import sqlite3
import tempfile
import zipfile
from contextlib import closing
from dataclasses import dataclass
from datetime import datetime
from datetime import timezone as dt_timezone
from pathlib import Path, PurePosixPath, PureWindowsPath
from typing import Any, Literal
from uuid import uuid4

from core.exceptions import DomainError
from django.conf import settings
from django.core.management import call_command
from django.db import connection, connections
from ninja import UploadedFile

from apps.backups import cloud_storage, importer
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
_GCS_ATTACHMENTS_PREFIX = 'attachments/'
_GCS_BACKUPS_PREFIX = 'backups/'

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class _ExtractedBackup:
    format: Literal['sqlite', 'portable_json']
    db_path: Path | None
    data_path: Path | None
    manifest: dict[str, Any] | None


def _is_sqlite_db() -> bool:
    return connection.vendor == 'sqlite'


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


def _iter_gcs_attachment_blobs() -> list[
    tuple[str, cloud_storage.GCSBlobInfo]
]:
    items: list[tuple[str, cloud_storage.GCSBlobInfo]] = []
    for blob in cloud_storage.list_blobs(_GCS_ATTACHMENTS_PREFIX):
        if not blob.name.startswith(_GCS_ATTACHMENTS_PREFIX):
            continue
        rel = blob.name[len(_GCS_ATTACHMENTS_PREFIX) :].lstrip('/')
        if not rel:
            continue
        posix = PurePosixPath(rel)
        if not posix.parts or posix.name == '.gitkeep':
            continue
        if any(part in {'', '.', '..'} for part in posix.parts):
            continue
        items.append((posix.as_posix(), blob))
    items.sort(key=lambda entry: entry[0])
    return items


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


def _iter_gcs_backup_blobs() -> list[tuple[str, cloud_storage.GCSBlobInfo]]:
    items: list[tuple[str, cloud_storage.GCSBlobInfo]] = []
    for blob in cloud_storage.list_blobs(_GCS_BACKUPS_PREFIX):
        if not blob.name.startswith(_GCS_BACKUPS_PREFIX):
            continue
        rel = blob.name[len(_GCS_BACKUPS_PREFIX) :]
        if (
            not rel
            or '/' in rel
            or not rel.lower().endswith('.zip')
            or not _SAFE_FILENAME_RE.match(rel)
        ):
            continue
        items.append((rel, blob))
    items.sort(key=lambda entry: (entry[1].updated, entry[0]), reverse=True)
    return items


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


def _validate_local_backup_filename(filename: str) -> str:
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
    return filename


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
    existing_names: set[str] | None = None,
) -> str:
    safe_prefix = _sanitize_prefix(prefix)
    stamp = datetime.now(dt_timezone.utc).strftime(_TIMESTAMP_FORMAT)
    base_name = f'{safe_prefix}_{stamp}'
    candidate = f'{base_name}.zip'

    if existing_names is not None:
        counter = 1
        while candidate in existing_names:
            candidate = f'{base_name}_{counter}.zip'
            counter += 1
        return candidate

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
    existing_names: set[str] | None = None,
) -> str:
    return generate_backup_filename(
        prefix=prefix,
        backups_dir=backups_dir,
        existing_names=existing_names,
    )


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
    if not _is_sqlite_db():
        payload = importer.export_portable_json_payload()
        canonical = json.dumps(
            payload['tables'],
            sort_keys=True,
            ensure_ascii=False,
            separators=(',', ':'),
        ).encode('utf-8')
        return hashlib.sha256(canonical).hexdigest()

    with tempfile.TemporaryDirectory(prefix='mf_hash_') as tmp_dir_name:
        db_snapshot_path = Path(tmp_dir_name) / 'db.sqlite3'
        _snapshot_database_to_file(db_snapshot_path)
        return _compute_sha256(db_snapshot_path)


def _write_attachments_into_zip(
    zf: zipfile.ZipFile,
    *,
    gcs_blobs: list[tuple[str, cloud_storage.GCSBlobInfo]] | None,
    local_dir: Path | None,
    local_files: list[Path] | None,
) -> None:
    if gcs_blobs is not None:
        for rel_posix, blob in gcs_blobs:
            data, _ = cloud_storage.download_bytes(blob.name)
            zf.writestr(f'attachments/{rel_posix}', data)
        return

    if local_dir is not None and local_files is not None:
        for file_path in local_files:
            rel_posix = file_path.relative_to(local_dir).as_posix()
            zf.write(file_path, arcname=f'attachments/{rel_posix}')


def build_backup_zip_to_path(
    dest_zip: Path,
    device_name: str | None = None,
) -> dict[str, Any]:
    resolved_device_name = _resolve_device_name(device_name)

    gcs_blobs: list[tuple[str, cloud_storage.GCSBlobInfo]] | None = None
    local_dir: Path | None = None
    local_files: list[Path] | None = None
    if cloud_storage.is_gcs_enabled():
        gcs_blobs = _iter_gcs_attachment_blobs()
        attachments_count = len(gcs_blobs)
    else:
        local_dir = _get_attachments_dir()
        local_files = _iter_attachment_files(local_dir)
        attachments_count = len(local_files)

    if not _is_sqlite_db():
        payload = importer.export_portable_json_payload()
        data_bytes = json.dumps(
            payload,
            indent=2,
            ensure_ascii=False,
        ).encode('utf-8')
        data_sha256 = hashlib.sha256(data_bytes).hexdigest()

        manifest: dict[str, Any] = {
            'format': importer.PORTABLE_FORMAT,
            'schema_version': importer.PORTABLE_SCHEMA_VERSION,
            'app_version': getattr(settings, 'APP_VERSION', '0.1.0'),
            'created_at': datetime.now(dt_timezone.utc).isoformat(),
            'device_name': resolved_device_name,
            'data_sha256': data_sha256,
            'db_sha256': data_sha256,
            'data_size_bytes': len(data_bytes),
            'attachments_count': attachments_count,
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
                zf.writestr('data.json', data_bytes)
                _write_attachments_into_zip(
                    zf,
                    gcs_blobs=gcs_blobs,
                    local_dir=local_dir,
                    local_files=local_files,
                )
            os.replace(staging_zip, dest_zip)
        except Exception:
            staging_zip.unlink(missing_ok=True)
            raise

        manifest['size_bytes'] = dest_zip.stat().st_size
        return manifest

    with tempfile.TemporaryDirectory(prefix='mf_backup_') as tmp_dir_name:
        tmp_dir = Path(tmp_dir_name)
        db_snapshot_path = tmp_dir / 'db.sqlite3'
        _snapshot_database_to_file(db_snapshot_path)

        db_sha256 = _compute_sha256(db_snapshot_path)
        db_size_bytes = db_snapshot_path.stat().st_size

        manifest = {
            'app_version': getattr(settings, 'APP_VERSION', '0.1.0'),
            'created_at': datetime.now(dt_timezone.utc).isoformat(),
            'device_name': resolved_device_name,
            'db_sha256': db_sha256,
            'db_size_bytes': db_size_bytes,
            'attachments_count': attachments_count,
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
                _write_attachments_into_zip(
                    zf,
                    gcs_blobs=gcs_blobs,
                    local_dir=local_dir,
                    local_files=local_files,
                )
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


def _get_postgres_database_size() -> int:
    try:
        with connection.cursor() as cursor:
            cursor.execute('SELECT pg_database_size(current_database());')
            row = cursor.fetchone()
        return int(row[0]) if row and row[0] is not None else 0
    except Exception:
        logger.debug(
            'Não foi possível consultar pg_database_size.',
            exc_info=True,
        )
        return 0


def get_backup_info() -> BackupInfoOut:
    if _is_sqlite_db():
        db_path, is_memory = _resolve_database_target()
        if is_memory or db_path is None:
            database_path_str = ':memory:'
            database_size_bytes = 0
        else:
            database_path_str = str(db_path)
            database_size_bytes = (
                db_path.stat().st_size if db_path.is_file() else 0
            )
    else:
        db_name = str(connection.settings_dict.get('NAME') or 'postgresql')
        db_host = str(connection.settings_dict.get('HOST') or '')
        database_path_str = (
            f'{connection.vendor}://{db_host}/{db_name}'
            if db_host
            else f'{connection.vendor}:///{db_name}'
        )
        database_size_bytes = (
            _get_postgres_database_size()
            if connection.vendor == 'postgresql'
            else 0
        )

    if cloud_storage.is_gcs_enabled():
        bucket = cloud_storage.get_gcs_bucket_name()
        attachments_dir_str = f'gs://{bucket}/attachments'
        backups_dir_str = f'gs://{bucket}/backups'
        attachments_count = len(_iter_gcs_attachment_blobs())
        backups_count = len(_iter_gcs_backup_blobs())
        storage_backend = 'gcs'
    else:
        attachments_dir = _get_attachments_dir()
        backups_dir = _get_backups_dir()
        attachments_dir_str = str(attachments_dir)
        backups_dir_str = str(backups_dir)
        attachments_count = len(_iter_attachment_files(attachments_dir))
        backups_count = len(_iter_local_backup_files(backups_dir))
        storage_backend = 'local'

    return BackupInfoOut(
        database_path=database_path_str,
        attachments_dir=attachments_dir_str,
        backups_dir=backups_dir_str,
        database_size_bytes=database_size_bytes,
        attachments_count=attachments_count,
        backups_count=backups_count,
        database_engine=connection.vendor,
        storage_backend=storage_backend,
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
    if cloud_storage.is_gcs_enabled():
        existing_names = {name for name, _ in _iter_gcs_backup_blobs()}
        filename = _generate_backup_filename(
            prefix=prefix,
            existing_names=existing_names,
        )
        with tempfile.TemporaryDirectory(
            prefix='mf_gcs_backup_'
        ) as tmp_dir_name:
            zip_path = Path(tmp_dir_name) / filename
            _build_backup_zip(zip_path)
            zip_bytes = zip_path.read_bytes()
        cloud_storage.upload_bytes(
            f'{_GCS_BACKUPS_PREFIX}{filename}',
            zip_bytes,
            content_type='application/zip',
        )
        return LocalBackupOut(
            filename=filename,
            size_bytes=len(zip_bytes),
            created_at=datetime.now(dt_timezone.utc),
            is_safety_backup=filename.startswith(_SAFETY_BACKUP_PREFIX),
        )

    backups_dir = _get_backups_dir()
    filename = _generate_backup_filename(
        prefix=prefix,
        backups_dir=backups_dir,
    )
    target_path = backups_dir / filename
    _build_backup_zip(target_path)
    return _build_local_backup_out(target_path)


def list_local_backups() -> list[LocalBackupOut]:
    if cloud_storage.is_gcs_enabled():
        return [
            LocalBackupOut(
                filename=filename,
                size_bytes=blob.size,
                created_at=blob.updated,
                is_safety_backup=filename.startswith(_SAFETY_BACKUP_PREFIX),
            )
            for filename, blob in _iter_gcs_backup_blobs()
        ]

    backups_dir = _get_backups_dir()
    return [
        _build_local_backup_out(path)
        for path in _iter_local_backup_files(backups_dir)
    ]


def get_local_backup_path(filename: str) -> Path:
    safe_name = _validate_local_backup_filename(filename)

    backups_dir = _get_backups_dir()
    candidate = (backups_dir / safe_name).resolve()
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


def read_local_backup_bytes(filename: str) -> tuple[bytes, str]:
    safe_name = _validate_local_backup_filename(filename)
    if cloud_storage.is_gcs_enabled():
        try:
            data, _ = cloud_storage.download_bytes(
                f'{_GCS_BACKUPS_PREFIX}{safe_name}'
            )
        except FileNotFoundError as exc:
            raise DomainError(
                detail='Arquivo de backup não encontrado.',
                code='BACKUP_NOT_FOUND',
                status_code=404,
            ) from exc
        return data, safe_name

    backup_path = get_local_backup_path(safe_name)
    return backup_path.read_bytes(), backup_path.name


def restore_local_backup(filename: str) -> RestoreBackupOut:
    safe_name = _validate_local_backup_filename(filename)
    if cloud_storage.is_gcs_enabled():
        try:
            data, _ = cloud_storage.download_bytes(
                f'{_GCS_BACKUPS_PREFIX}{safe_name}'
            )
        except FileNotFoundError as exc:
            raise DomainError(
                detail='Arquivo de backup não encontrado.',
                code='BACKUP_NOT_FOUND',
                status_code=404,
            ) from exc
        with tempfile.TemporaryDirectory(
            prefix='mf_gcs_restore_'
        ) as tmp_dir_name:
            temp_zip = Path(tmp_dir_name) / safe_name
            temp_zip.write_bytes(data)
            return restore_backup_from_zip_path(temp_zip)

    backup_path = get_local_backup_path(safe_name)
    return restore_backup_from_zip_path(backup_path)


def delete_local_backup(filename: str) -> None:
    safe_name = _validate_local_backup_filename(filename)
    if cloud_storage.is_gcs_enabled():
        deleted = cloud_storage.delete_blob(
            f'{_GCS_BACKUPS_PREFIX}{safe_name}'
        )
        if not deleted:
            raise DomainError(
                detail='Arquivo de backup não encontrado.',
                code='BACKUP_NOT_FOUND',
                status_code=404,
            )
        return

    backup_path = get_local_backup_path(safe_name)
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

    if parts in {('manifest.json',), ('db.sqlite3',), ('data.json',)}:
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
) -> _ExtractedBackup:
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

    manifest_data: dict[str, Any] | None = None
    manifest_path = extract_root / 'manifest.json'
    if manifest_path.is_file():
        try:
            parsed_manifest = json.loads(manifest_path.read_text('utf-8'))
        except (ValueError, OSError) as exc:
            raise DomainError(
                detail='O arquivo manifest.json do backup é inválido.',
                code='INVALID_BACKUP_ARCHIVE',
                status_code=400,
            ) from exc

        if not isinstance(parsed_manifest, dict):
            raise DomainError(
                detail='O arquivo manifest.json do backup é inválido.',
                code='INVALID_BACKUP_ARCHIVE',
                status_code=400,
            )
        manifest_data = parsed_manifest

    extracted_db_path = extract_root / 'db.sqlite3'
    extracted_data_path = extract_root / 'data.json'

    manifest_format = (
        str(manifest_data.get('format') or '').strip()
        if manifest_data is not None
        else ''
    )
    is_portable_json = manifest_format == importer.PORTABLE_FORMAT or (
        extracted_data_path.is_file() and not extracted_db_path.is_file()
    )

    if is_portable_json:
        if (
            not extracted_data_path.is_file()
            or extracted_data_path.stat().st_size == 0
        ):
            raise DomainError(
                detail='O backup portátil não contém um arquivo data.json '
                'válido.',
                code='INVALID_BACKUP_ARCHIVE',
                status_code=400,
            )
        if manifest_data is not None:
            expected_sha = manifest_data.get('data_sha256')
            if expected_sha is None:
                expected_sha = manifest_data.get('db_sha256')
            if expected_sha is not None:
                actual_sha = _compute_sha256(extracted_data_path)
                if not isinstance(
                    expected_sha, str
                ) or not hmac.compare_digest(
                    actual_sha.lower(),
                    expected_sha.strip().lower(),
                ):
                    raise DomainError(
                        detail=(
                            'A verificação de integridade (SHA-256) dos '
                            'dados portáteis falhou.'
                        ),
                        code='BACKUP_CHECKSUM_MISMATCH',
                        status_code=400,
                    )
        return _ExtractedBackup(
            format='portable_json',
            db_path=None,
            data_path=extracted_data_path,
            manifest=manifest_data,
        )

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

    if manifest_data is not None:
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

    return _ExtractedBackup(
        format='sqlite',
        db_path=extracted_db_path,
        data_path=None,
        manifest=manifest_data,
    )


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
    extracted_attachments_dir = extract_dir / 'attachments'

    if cloud_storage.is_gcs_enabled():
        for _, blob in _iter_gcs_attachment_blobs():
            cloud_storage.delete_blob(blob.name)

        restored_count = 0
        if extracted_attachments_dir.is_dir():
            for src_file in sorted(extracted_attachments_dir.rglob('*')):
                if not src_file.is_file() or src_file.name == '.gitkeep':
                    continue
                rel_posix = src_file.relative_to(
                    extracted_attachments_dir
                ).as_posix()
                content_type, _ = mimetypes.guess_type(src_file.name)
                cloud_storage.upload_bytes(
                    f'{_GCS_ATTACHMENTS_PREFIX}{rel_posix}',
                    src_file.read_bytes(),
                    content_type=content_type or 'application/octet-stream',
                )
                restored_count += 1
        return restored_count

    attachments_dir = _get_attachments_dir()

    for entry in list(attachments_dir.iterdir()):
        if entry.name == '.gitkeep':
            continue
        if entry.is_dir() and not entry.is_symlink():
            shutil.rmtree(entry)
        else:
            entry.unlink(missing_ok=True)

    restored_count = 0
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


def _parse_portable_json_file(data_path: Path) -> dict[str, Any]:
    try:
        payload = json.loads(data_path.read_text(encoding='utf-8'))
    except (ValueError, OSError) as exc:
        raise DomainError(
            detail='O arquivo data.json do backup portátil é inválido.',
            code='INVALID_BACKUP_ARCHIVE',
            status_code=400,
        ) from exc
    importer.validate_portable_payload(payload)
    return payload


def restore_backup_from_zip_path(zip_path: Path) -> RestoreBackupOut:
    with tempfile.TemporaryDirectory(prefix='mf_restore_') as tmp_dir_name:
        extract_dir = Path(tmp_dir_name)
        extracted = _extract_and_validate_backup(zip_path, extract_dir)

        if extracted.format == 'portable_json':
            assert extracted.data_path is not None
            payload = _parse_portable_json_file(extracted.data_path)
            safety_backup = create_local_backup(prefix='pre_restore')
            imported_records = importer.load_portable_payload_into_db(payload)
            restored_attachments_count = _restore_attachments(extract_dir)
            return RestoreBackupOut(
                status='restored',
                safety_backup_filename=safety_backup.filename,
                restored_attachments_count=restored_attachments_count,
                restored_at=datetime.now(dt_timezone.utc),
                source_format='portable_json',
                imported_records=imported_records,
            )

        assert extracted.db_path is not None
        if _is_sqlite_db():
            safety_backup = create_local_backup(prefix='pre_restore')
            is_memory = _restore_database_file(extracted.db_path)
            restored_attachments_count = _restore_attachments(extract_dir)
            if not is_memory:
                call_command('migrate', interactive=False, verbosity=0)
            return RestoreBackupOut(
                status='restored',
                safety_backup_filename=safety_backup.filename,
                restored_attachments_count=restored_attachments_count,
                restored_at=datetime.now(dt_timezone.utc),
                source_format='sqlite',
            )

        # PostgreSQL (or other non-SQLite DB) importing a Desktop SQLite .zip
        payload = importer.extract_sqlite_to_portable_payload(
            extracted.db_path
        )
        safety_backup = create_local_backup(prefix='pre_restore')
        imported_records = importer.load_portable_payload_into_db(payload)
        restored_attachments_count = _restore_attachments(extract_dir)
        return RestoreBackupOut(
            status='restored',
            safety_backup_filename=safety_backup.filename,
            restored_attachments_count=restored_attachments_count,
            restored_at=datetime.now(dt_timezone.utc),
            source_format='sqlite',
            imported_records=imported_records,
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
