from __future__ import annotations

import hmac
import json
import logging
import os
import re
import shutil
import socket
import subprocess
import tempfile
import zipfile
from datetime import datetime
from datetime import timezone as dt_timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

from core.exceptions import DomainError
from django.conf import settings

from apps.backups import services
from apps.backups.schemas import (
    RemoteBackupOut,
    RestoreBackupOut,
    SyncActionOut,
    SyncConfigIn,
    SyncConfigOut,
    SyncStatusOut,
)

logger = logging.getLogger(__name__)

_SYNC_CONFIG_FILENAME = 'sync_config.json'
_BACKUP_PREFIX = 'minhas_financas_backup_'
_SAFETY_PREFIX = 'pre_restore_'
_MAX_MANIFEST_BYTES = 1024 * 1024  # 1 MB
_RCLONE_REMOTE_RE = re.compile(r'^[A-Za-z0-9._-]+:[A-Za-z0-9._/\- ]*$')
_FRACTIONAL_SECONDS_RE = re.compile(r'(\.\d{6})\d+')


def _default_device_name() -> str:
    return socket.gethostname().strip() or 'Desktop'


def _get_sync_config_path() -> Path:
    data_dir = Path(settings.DATA_DIR).resolve()
    data_dir.mkdir(parents=True, exist_ok=True)
    return data_dir / _SYNC_CONFIG_FILENAME


def _parse_iso_datetime(raw: Any) -> datetime | None:
    if not isinstance(raw, str):
        return None
    text = raw.strip()
    if not text:
        return None
    if text.endswith('Z'):
        text = f'{text[:-1]}+00:00'
    text = _FRACTIONAL_SECONDS_RE.sub(r'\1', text)
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=dt_timezone.utc)
    return parsed


def _save_sync_config(config: SyncConfigOut) -> SyncConfigOut:
    config_path = _get_sync_config_path()
    config_path.parent.mkdir(parents=True, exist_ok=True)
    staging_path = (
        config_path.parent / f'.{config_path.name}.{uuid4().hex}.tmp'
    )
    payload = json.dumps(
        config.model_dump(mode='json'),
        indent=2,
        ensure_ascii=False,
    )
    try:
        staging_path.write_text(payload, encoding='utf-8')
        os.replace(staging_path, config_path)
    except Exception:
        staging_path.unlink(missing_ok=True)
        raise
    return config


def get_sync_config() -> SyncConfigOut:
    config_path = _get_sync_config_path()
    if not config_path.is_file():
        return SyncConfigOut(device_name=_default_device_name())

    try:
        raw_data = json.loads(config_path.read_text(encoding='utf-8'))
        if not isinstance(raw_data, dict):
            raise ValueError('sync_config.json não contém um objeto JSON.')
        if not str(raw_data.get('device_name') or '').strip():
            raw_data['device_name'] = _default_device_name()
        return SyncConfigOut.model_validate(raw_data)
    except Exception:
        logger.warning(
            'Arquivo sync_config.json inválido; usando configuração padrão.',
            exc_info=True,
        )
        return SyncConfigOut(device_name=_default_device_name())


def get_device_name() -> str:
    return get_sync_config().device_name or _default_device_name()


def is_rclone_available() -> bool:
    return shutil.which('rclone') is not None


def _validate_rclone_remote(raw_remote: str | None) -> str:
    remote = (raw_remote or '').strip()
    if (
        not remote
        or remote.startswith('-')
        or not _RCLONE_REMOTE_RE.match(remote)
    ):
        raise DomainError(
            detail=(
                'Remote rclone inválido. Use o formato "remote:Pasta", '
                'ex.: gdrive:MinhasFinancas.'
            ),
            code='INVALID_RCLONE_REMOTE',
            status_code=400,
        )

    remote_name, remote_path = remote.split(':', 1)
    if not remote_name or remote_name.startswith('-'):
        raise DomainError(
            detail='Nome do remote rclone inválido.',
            code='INVALID_RCLONE_REMOTE',
            status_code=400,
        )

    path_segments = [seg for seg in remote_path.split('/') if seg]
    if any(seg in {'.', '..'} for seg in path_segments):
        raise DomainError(
            detail='Caminho do remote rclone contém segmentos inválidos.',
            code='INVALID_RCLONE_REMOTE',
            status_code=400,
        )

    cleaned_path = remote_path.rstrip('/')
    return f'{remote_name}:{cleaned_path}'


def _resolve_sync_folder(
    raw_path: str | None,
    *,
    create_if_missing: bool = False,
) -> Path:
    text = (raw_path or '').strip()
    if not text:
        raise DomainError(
            detail='Informe o caminho da pasta sincronizada.',
            code='INVALID_SYNC_FOLDER',
            status_code=400,
        )

    folder = Path(text).expanduser()
    if folder.exists() and not folder.is_dir():
        raise DomainError(
            detail='O caminho informado é um arquivo, não uma pasta.',
            code='INVALID_SYNC_FOLDER',
            status_code=400,
        )

    if not folder.exists():
        if not create_if_missing:
            raise DomainError(
                detail='A pasta sincronizada configurada não existe.',
                code='SYNC_FOLDER_NOT_FOUND',
                status_code=404,
            )
        try:
            folder.mkdir(parents=True, exist_ok=True)
        except OSError as exc:
            raise DomainError(
                detail=(
                    'Não foi possível criar ou acessar a pasta '
                    f'sincronizada: {exc}.'
                ),
                code='INVALID_SYNC_FOLDER',
                status_code=400,
            ) from exc

    resolved = folder.resolve()
    if not resolved.is_dir():
        raise DomainError(
            detail='O caminho informado não é uma pasta válida.',
            code='INVALID_SYNC_FOLDER',
            status_code=400,
        )
    return resolved


def _validate_remote_filename(filename: str) -> str:
    cleaned = filename.strip()
    if (
        not cleaned
        or Path(cleaned).name != cleaned
        or '/' in cleaned
        or '\\' in cleaned
        or '..' in cleaned
        or '\x00' in cleaned
        or cleaned.startswith('-')
        or not cleaned.lower().endswith('.zip')
    ):
        raise DomainError(
            detail='Nome de arquivo de backup remoto inválido.',
            code='INVALID_BACKUP_FILENAME',
            status_code=400,
        )
    return cleaned


def _join_rclone_path(remote: str, filename: str) -> str:
    if remote.endswith(':'):
        return f'{remote}{filename}'
    return f'{remote.rstrip("/")}/{filename}'


def _read_zip_manifest_safely(zip_path: Path) -> dict[str, Any] | None:
    if not zip_path.is_file() or not zipfile.is_zipfile(zip_path):
        return None
    try:
        with zipfile.ZipFile(zip_path, 'r') as zf:
            try:
                info = zf.getinfo('manifest.json')
            except KeyError:
                return None
            if info.is_dir() or info.file_size > _MAX_MANIFEST_BYTES:
                return None
            raw = zf.read(info)
        data = json.loads(raw.decode('utf-8'))
        return data if isinstance(data, dict) else None
    except (zipfile.BadZipFile, OSError, UnicodeDecodeError, ValueError):
        return None


def _inspect_local_remote_zip(zip_path: Path) -> RemoteBackupOut | None:
    name = zip_path.name
    if (
        not zip_path.is_file()
        or name.startswith('.')
        or name.startswith(_SAFETY_PREFIX)
        or zip_path.suffix.lower() != '.zip'
    ):
        return None

    if not zipfile.is_zipfile(zip_path):
        return None

    manifest: dict[str, Any] | None = None
    try:
        with zipfile.ZipFile(zip_path, 'r') as zf:
            names = set(zf.namelist())
            if 'db.sqlite3' not in names and 'manifest.json' not in names:
                return None
            if 'manifest.json' in names:
                info = zf.getinfo('manifest.json')
                if not info.is_dir() and info.file_size <= _MAX_MANIFEST_BYTES:
                    parsed = json.loads(zf.read(info).decode('utf-8'))
                    if isinstance(parsed, dict):
                        manifest = parsed
    except (zipfile.BadZipFile, OSError, UnicodeDecodeError, ValueError):
        return None

    stat = zip_path.stat()
    fallback_dt = datetime.fromtimestamp(stat.st_mtime, tz=dt_timezone.utc)

    created_at = fallback_dt
    device_name: str | None = None
    db_sha256: str | None = None
    attachments_count: int | None = None

    if manifest is not None:
        parsed_dt = _parse_iso_datetime(manifest.get('created_at'))
        if parsed_dt is not None:
            created_at = parsed_dt
        raw_device = manifest.get('device_name')
        if isinstance(raw_device, str) and raw_device.strip():
            device_name = raw_device.strip()
        raw_sha = manifest.get('db_sha256')
        if isinstance(raw_sha, str) and raw_sha.strip():
            db_sha256 = raw_sha.strip()
        raw_att = manifest.get('attachments_count')
        if isinstance(raw_att, int) and not isinstance(raw_att, bool):
            attachments_count = raw_att

    return RemoteBackupOut(
        filename=name,
        size_bytes=stat.st_size,
        created_at=created_at,
        device_name=device_name,
        db_sha256=db_sha256,
        attachments_count=attachments_count,
    )


def _run_rclone(
    args: list[str],
    *,
    timeout: int = 30,
    allow_not_found: bool = False,
) -> subprocess.CompletedProcess[str]:
    try:
        result = subprocess.run(
            ['rclone', *args],
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
    except FileNotFoundError as exc:
        raise DomainError(
            detail=(
                'rclone não encontrado no sistema. Instale o rclone ou '
                'utilize o modo Pasta Sincronizada.'
            ),
            code='RCLONE_NOT_INSTALLED',
            status_code=400,
        ) from exc
    except subprocess.TimeoutExpired as exc:
        raise DomainError(
            detail=(
                'Tempo esgotado ao comunicar com o provedor de nuvem '
                'via rclone.'
            ),
            code='RCLONE_TIMEOUT',
            status_code=504,
        ) from exc

    if result.returncode != 0:
        stderr_lower = (result.stderr or '').lower()
        if allow_not_found and (
            result.returncode == 3 or 'directory not found' in stderr_lower
        ):
            return result
        err_text = (result.stderr or result.stdout or '').strip()[:300]
        raise DomainError(
            detail=(
                f'Erro ao executar rclone: {err_text or "falha desconhecida"}.'
            ),
            code='RCLONE_ERROR',
            status_code=502,
        )
    return result


def update_sync_config(payload: SyncConfigIn) -> SyncConfigOut:
    if payload.keep_last_n < 1 or payload.keep_last_n > 100:
        raise DomainError(
            detail=(
                'A quantidade de backups mantidos deve estar entre 1 e 100.'
            ),
            code='INVALID_SYNC_CONFIG',
            status_code=400,
        )

    existing = get_sync_config()

    provider = payload.provider
    provider_label = (
        payload.provider_label.strip()[:80]
        if payload.provider_label and payload.provider_label.strip()
        else 'Google Drive'
    )
    device_name = (
        payload.device_name.strip()[:80]
        if payload.device_name and payload.device_name.strip()
        else _default_device_name()
    )

    sync_folder_path: str | None = (
        payload.sync_folder_path.strip()
        if payload.sync_folder_path and payload.sync_folder_path.strip()
        else None
    )
    rclone_remote: str | None = (
        payload.rclone_remote.strip()
        if payload.rclone_remote and payload.rclone_remote.strip()
        else None
    )

    if provider == 'local_folder':
        resolved_folder = _resolve_sync_folder(
            sync_folder_path,
            create_if_missing=True,
        )
        sync_folder_path = str(resolved_folder)
    elif provider == 'rclone':
        rclone_remote = _validate_rclone_remote(rclone_remote)

    destination_changed = (
        existing.provider != provider
        or existing.sync_folder_path != sync_folder_path
        or existing.rclone_remote != rclone_remote
    )

    updated = SyncConfigOut(
        provider=provider,
        provider_label=provider_label,
        sync_folder_path=sync_folder_path,
        rclone_remote=rclone_remote,
        device_name=device_name,
        auto_backup_on_close=payload.auto_backup_on_close,
        auto_check_on_startup=payload.auto_check_on_startup,
        keep_last_n=payload.keep_last_n,
        last_synced_at=(
            None if destination_changed else existing.last_synced_at
        ),
        last_synced_filename=(
            None if destination_changed else existing.last_synced_filename
        ),
        last_synced_sha256=(
            None if destination_changed else existing.last_synced_sha256
        ),
    )
    return _save_sync_config(updated)


def _list_local_folder_backups(sync_dir: Path) -> list[RemoteBackupOut]:
    items: list[RemoteBackupOut] = []
    for entry in sync_dir.iterdir():
        inspected = _inspect_local_remote_zip(entry)
        if inspected is not None:
            items.append(inspected)

    epoch_min = datetime.min.replace(tzinfo=dt_timezone.utc)
    items.sort(
        key=lambda item: (item.created_at or epoch_min, item.filename),
        reverse=True,
    )
    return items


def _list_rclone_backups(remote: str) -> list[RemoteBackupOut]:
    result = _run_rclone(
        ['lsjson', remote],
        timeout=30,
        allow_not_found=True,
    )
    if result.returncode != 0:
        return []

    try:
        entries = json.loads(result.stdout or '[]')
    except ValueError as exc:
        raise DomainError(
            detail='Resposta inválida do rclone ao listar backups remotos.',
            code='RCLONE_ERROR',
            status_code=502,
        ) from exc

    if not isinstance(entries, list):
        return []

    items: list[RemoteBackupOut] = []
    for entry in entries:
        if not isinstance(entry, dict) or entry.get('IsDir'):
            continue
        name = str(entry.get('Name') or '').strip()
        if (
            not name
            or name.startswith('.')
            or name.startswith(_SAFETY_PREFIX)
            or not name.lower().endswith('.zip')
        ):
            continue
        size_raw = entry.get('Size', 0)
        size_bytes = (
            int(size_raw) if isinstance(size_raw, int) and size_raw >= 0 else 0
        )
        mod_time = _parse_iso_datetime(entry.get('ModTime'))
        items.append(
            RemoteBackupOut(
                filename=name,
                size_bytes=size_bytes,
                created_at=mod_time,
                device_name=None,
                db_sha256=None,
                attachments_count=None,
            )
        )

    epoch_min = datetime.min.replace(tzinfo=dt_timezone.utc)
    items.sort(
        key=lambda item: (item.created_at or epoch_min, item.filename),
        reverse=True,
    )
    return items


def list_remote_backups() -> list[RemoteBackupOut]:
    config = get_sync_config()
    if config.provider == 'none':
        return []

    if config.provider == 'local_folder':
        sync_dir = _resolve_sync_folder(
            config.sync_folder_path,
            create_if_missing=False,
        )
        return _list_local_folder_backups(sync_dir)

    remote = _validate_rclone_remote(config.rclone_remote)
    return _list_rclone_backups(remote)


def _hashes_equal(first: str | None, second: str | None) -> bool:
    if not first or not second:
        return False
    return hmac.compare_digest(first.strip().lower(), second.strip().lower())


def get_sync_status() -> SyncStatusOut:
    config = get_sync_config()
    rclone_available = is_rclone_available()

    if config.provider == 'none':
        return SyncStatusOut(
            state='not_configured',
            message=(
                'Sincronização em nuvem não configurada. '
                'Escolha uma pasta sincronizada ou um remote rclone.'
            ),
            rclone_available=rclone_available,
            latest_remote=None,
            remote_backups_count=0,
            config=config,
        )

    try:
        remote_backups = list_remote_backups()
    except DomainError as exc:
        return SyncStatusOut(
            state='error',
            message=exc.detail,
            rclone_available=rclone_available,
            latest_remote=None,
            remote_backups_count=0,
            config=config,
        )
    except Exception as exc:
        logger.warning('Falha ao verificar status de sync.', exc_info=True)
        return SyncStatusOut(
            state='error',
            message=f'Erro ao consultar backups na nuvem: {exc}',
            rclone_available=rclone_available,
            latest_remote=None,
            remote_backups_count=0,
            config=config,
        )

    if not remote_backups:
        return SyncStatusOut(
            state='local_newer',
            message=(
                'Nenhum backup encontrado na nuvem ainda. '
                'Envie seu primeiro backup.'
            ),
            rclone_available=rclone_available,
            latest_remote=None,
            remote_backups_count=0,
            config=config,
        )

    latest_remote = remote_backups[0]
    try:
        current_db_sha256 = services.compute_current_db_sha256()
    except Exception as exc:
        logger.warning(
            'Falha ao calcular SHA-256 atual do banco.',
            exc_info=True,
        )
        return SyncStatusOut(
            state='error',
            message=f'Erro ao calcular hash do banco local: {exc}',
            rclone_available=rclone_available,
            latest_remote=latest_remote,
            remote_backups_count=len(remote_backups),
            config=config,
        )

    last_sha = config.last_synced_sha256
    device_origin = latest_remote.device_name or 'outro dispositivo'

    if latest_remote.db_sha256:
        if _hashes_equal(latest_remote.db_sha256, current_db_sha256):
            return SyncStatusOut(
                state='up_to_date',
                message=(
                    'Banco local sincronizado com o backup mais recente '
                    'na nuvem.'
                ),
                rclone_available=rclone_available,
                latest_remote=latest_remote,
                remote_backups_count=len(remote_backups),
                config=config,
            )

        if not _hashes_equal(latest_remote.db_sha256, last_sha):
            if last_sha is None or _hashes_equal(current_db_sha256, last_sha):
                return SyncStatusOut(
                    state='remote_newer',
                    message=(
                        f'Backup mais recente disponível de {device_origin}.'
                    ),
                    rclone_available=rclone_available,
                    latest_remote=latest_remote,
                    remote_backups_count=len(remote_backups),
                    config=config,
                )
            return SyncStatusOut(
                state='diverged',
                message=(
                    'Há alterações locais e também um backup diferente '
                    'na nuvem.'
                ),
                rclone_available=rclone_available,
                latest_remote=latest_remote,
                remote_backups_count=len(remote_backups),
                config=config,
            )

        return SyncStatusOut(
            state='local_newer',
            message='Há alterações locais ainda não enviadas para a nuvem.',
            rclone_available=rclone_available,
            latest_remote=latest_remote,
            remote_backups_count=len(remote_backups),
            config=config,
        )

    # Fallback when remote metadata has no db_sha256 (e.g., rclone lsjson)
    if (
        config.last_synced_filename
        and latest_remote.filename == config.last_synced_filename
    ):
        if _hashes_equal(current_db_sha256, last_sha):
            return SyncStatusOut(
                state='up_to_date',
                message=(
                    'Banco local sincronizado com o backup mais recente '
                    'na nuvem.'
                ),
                rclone_available=rclone_available,
                latest_remote=latest_remote,
                remote_backups_count=len(remote_backups),
                config=config,
            )
        return SyncStatusOut(
            state='local_newer',
            message='Há alterações locais ainda não enviadas para a nuvem.',
            rclone_available=rclone_available,
            latest_remote=latest_remote,
            remote_backups_count=len(remote_backups),
            config=config,
        )

    if last_sha is None or _hashes_equal(current_db_sha256, last_sha):
        return SyncStatusOut(
            state='remote_newer',
            message=f'Backup mais recente disponível de {device_origin}.',
            rclone_available=rclone_available,
            latest_remote=latest_remote,
            remote_backups_count=len(remote_backups),
            config=config,
        )

    return SyncStatusOut(
        state='diverged',
        message=(
            'Há alterações locais e também um backup diferente na nuvem.'
        ),
        rclone_available=rclone_available,
        latest_remote=latest_remote,
        remote_backups_count=len(remote_backups),
        config=config,
    )


def _rotate_local_folder_backups(
    sync_dir: Path,
    keep_last_n: int,
    *,
    protected_filename: str,
) -> None:
    managed_files = [
        path
        for path in sync_dir.iterdir()
        if path.is_file()
        and path.name.startswith(_BACKUP_PREFIX)
        and path.suffix.lower() == '.zip'
    ]
    managed_files.sort(
        key=lambda item: (item.stat().st_mtime_ns, item.name),
        reverse=True,
    )
    for old_file in managed_files[keep_last_n:]:
        if old_file.name == protected_filename:
            continue
        old_file.unlink(missing_ok=True)


def _rotate_rclone_backups(
    remote: str,
    keep_last_n: int,
    *,
    protected_filename: str,
) -> None:
    try:
        remote_items = [
            item
            for item in _list_rclone_backups(remote)
            if item.filename.startswith(_BACKUP_PREFIX)
        ]
        for old_item in remote_items[keep_last_n:]:
            if old_item.filename == protected_filename:
                continue
            target = _join_rclone_path(remote, old_item.filename)
            _run_rclone(['deletefile', target], timeout=30)
    except Exception:
        logger.warning(
            'Não foi possível rotacionar backups antigos no rclone.',
            exc_info=True,
        )


def push_backup_to_cloud() -> SyncActionOut:
    config = get_sync_config()
    if config.provider == 'none':
        raise DomainError(
            detail='Sincronização em nuvem não configurada.',
            code='SYNC_NOT_CONFIGURED',
            status_code=400,
        )

    device_name = config.device_name or _default_device_name()

    if config.provider == 'local_folder':
        sync_dir = _resolve_sync_folder(
            config.sync_folder_path,
            create_if_missing=True,
        )
        filename = services.generate_backup_filename(
            prefix='minhas_financas_backup',
            backups_dir=sync_dir,
        )
        dest_zip = sync_dir / filename
        manifest = services.build_backup_zip_to_path(
            dest_zip,
            device_name=device_name,
        )
        _rotate_local_folder_backups(
            sync_dir,
            config.keep_last_n,
            protected_filename=filename,
        )
    else:
        remote = _validate_rclone_remote(config.rclone_remote)
        filename = services.generate_backup_filename(
            prefix='minhas_financas_backup'
        )
        with tempfile.TemporaryDirectory(
            prefix='mf_rclone_push_'
        ) as tmp_dir_name:
            tmp_zip = Path(tmp_dir_name) / filename
            manifest = services.build_backup_zip_to_path(
                tmp_zip,
                device_name=device_name,
            )
            remote_target = _join_rclone_path(remote, filename)
            _run_rclone(
                ['copyto', str(tmp_zip), remote_target],
                timeout=120,
            )
        _rotate_rclone_backups(
            remote,
            config.keep_last_n,
            protected_filename=filename,
        )

    synced_at = datetime.now(dt_timezone.utc)
    updated_config = config.model_copy(
        update={
            'last_synced_at': synced_at,
            'last_synced_filename': filename,
            'last_synced_sha256': manifest['db_sha256'],
        }
    )
    _save_sync_config(updated_config)

    return SyncActionOut(
        status='pushed',
        filename=filename,
        size_bytes=int(manifest['size_bytes']),
        device_name=str(manifest['device_name']),
        synced_at=synced_at,
        message=(
            f'Backup {filename} enviado com sucesso para '
            f'{config.provider_label}.'
        ),
    )


def pull_backup_from_cloud(filename: str | None = None) -> RestoreBackupOut:
    config = get_sync_config()
    if config.provider == 'none':
        raise DomainError(
            detail='Sincronização em nuvem não configurada.',
            code='SYNC_NOT_CONFIGURED',
            status_code=400,
        )

    if filename is None or not filename.strip():
        remote_backups = list_remote_backups()
        if not remote_backups:
            raise DomainError(
                detail='Nenhum backup encontrado na nuvem para importar.',
                code='NO_REMOTE_BACKUP',
                status_code=404,
            )
        target_filename = _validate_remote_filename(remote_backups[0].filename)
    else:
        target_filename = _validate_remote_filename(filename)

    manifest_sha256: str | None = None

    if config.provider == 'local_folder':
        sync_dir = _resolve_sync_folder(
            config.sync_folder_path,
            create_if_missing=False,
        )
        zip_path = (sync_dir / target_filename).resolve()
        if not zip_path.is_relative_to(sync_dir) or zip_path == sync_dir:
            raise DomainError(
                detail='Caminho de arquivo de backup remoto inválido.',
                code='INVALID_BACKUP_FILENAME',
                status_code=400,
            )
        if not zip_path.is_file():
            raise DomainError(
                detail='Arquivo de backup remoto não encontrado.',
                code='NO_REMOTE_BACKUP',
                status_code=404,
            )
        manifest = _read_zip_manifest_safely(zip_path)
        if manifest and isinstance(manifest.get('db_sha256'), str):
            manifest_sha256 = manifest['db_sha256'].strip() or None
        restore_result = services.restore_backup_from_zip_path(zip_path)
    else:
        remote = _validate_rclone_remote(config.rclone_remote)
        with tempfile.TemporaryDirectory(
            prefix='mf_rclone_pull_'
        ) as tmp_dir_name:
            tmp_zip = Path(tmp_dir_name) / target_filename
            remote_source = _join_rclone_path(remote, target_filename)
            _run_rclone(
                ['copyto', remote_source, str(tmp_zip)],
                timeout=120,
            )
            if not tmp_zip.is_file():
                raise DomainError(
                    detail='Arquivo de backup remoto não encontrado.',
                    code='NO_REMOTE_BACKUP',
                    status_code=404,
                )
            manifest = _read_zip_manifest_safely(tmp_zip)
            if manifest and isinstance(manifest.get('db_sha256'), str):
                manifest_sha256 = manifest['db_sha256'].strip() or None
            restore_result = services.restore_backup_from_zip_path(tmp_zip)

    restored_sha256 = manifest_sha256 or services.compute_current_db_sha256()
    synced_at = datetime.now(dt_timezone.utc)
    updated_config = config.model_copy(
        update={
            'last_synced_at': synced_at,
            'last_synced_filename': target_filename,
            'last_synced_sha256': restored_sha256,
        }
    )
    _save_sync_config(updated_config)
    return restore_result


def run_auto_backup_on_close_if_enabled() -> SyncActionOut | None:
    config = get_sync_config()
    if config.provider == 'none' or not config.auto_backup_on_close:
        return None
    return push_backup_to_cloud()
