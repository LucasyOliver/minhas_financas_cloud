from __future__ import annotations

import mimetypes
from dataclasses import dataclass
from datetime import datetime
from datetime import timezone as dt_timezone
from pathlib import PurePosixPath
from typing import Any

from django.conf import settings
from google.api_core.exceptions import NotFound
from google.cloud import storage

_CACHED_CLIENT: Any = None
_CACHED_CLIENT_CLS: Any = None


@dataclass(frozen=True)
class GCSBlobInfo:
    name: str
    size: int
    updated: datetime
    content_type: str


def get_gcs_bucket_name() -> str:
    return str(getattr(settings, 'GCS_BUCKET_NAME', '') or '').strip()


def is_gcs_enabled() -> bool:
    return bool(get_gcs_bucket_name())


def _normalize_blob_path(blob_path: str) -> str:
    raw = (blob_path or '').strip().lstrip('/')
    if not raw or '\x00' in raw or '\\' in raw:
        raise ValueError(f'Caminho de objeto GCS inválido: {blob_path!r}')
    posix = PurePosixPath(raw)
    if not posix.parts or any(p in {'', '.', '..'} for p in posix.parts):
        raise ValueError(f'Caminho de objeto GCS inválido: {blob_path!r}')
    return posix.as_posix()


def _normalize_prefix(prefix: str) -> str:
    raw = (prefix or '').strip().lstrip('/')
    if not raw:
        return ''
    if '\x00' in raw or '\\' in raw:
        raise ValueError(f'Prefixo GCS inválido: {prefix!r}')
    has_trailing_slash = raw.endswith('/')
    posix = PurePosixPath(raw.rstrip('/'))
    if any(p in {'', '.', '..'} for p in posix.parts):
        raise ValueError(f'Prefixo GCS inválido: {prefix!r}')
    normalized = posix.as_posix()
    return f'{normalized}/' if has_trailing_slash else normalized


def _get_client() -> storage.Client:
    global _CACHED_CLIENT, _CACHED_CLIENT_CLS
    client_cls = storage.Client
    if _CACHED_CLIENT is None or _CACHED_CLIENT_CLS is not client_cls:
        _CACHED_CLIENT = client_cls()
        _CACHED_CLIENT_CLS = client_cls
    return _CACHED_CLIENT


def _get_bucket() -> Any:
    bucket_name = get_gcs_bucket_name()
    if not bucket_name:
        raise RuntimeError('GCS_BUCKET_NAME não está configurado.')
    return _get_client().bucket(bucket_name)


def upload_bytes(
    blob_path: str,
    data: bytes,
    content_type: str = 'application/octet-stream',
) -> None:
    normalized = _normalize_blob_path(blob_path)
    resolved_type = content_type or 'application/octet-stream'
    blob = _get_bucket().blob(normalized)
    blob.upload_from_string(data, content_type=resolved_type)


def download_bytes(blob_path: str) -> tuple[bytes, str]:
    normalized = _normalize_blob_path(blob_path)
    blob = _get_bucket().blob(normalized)
    try:
        data = blob.download_as_bytes()
    except NotFound as exc:
        raise FileNotFoundError(normalized) from exc

    content_type = getattr(blob, 'content_type', None)
    if not content_type:
        guessed, _ = mimetypes.guess_type(normalized)
        content_type = guessed or 'application/octet-stream'
    return data, str(content_type)


def delete_blob(blob_path: str) -> bool:
    normalized = _normalize_blob_path(blob_path)
    blob = _get_bucket().blob(normalized)
    try:
        blob.delete()
        return True
    except NotFound:
        return False


def list_blobs(prefix: str = '') -> list[GCSBlobInfo]:
    normalized_prefix = _normalize_prefix(prefix)
    bucket = _get_bucket()
    items: list[GCSBlobInfo] = []
    for blob in bucket.list_blobs(prefix=normalized_prefix or None):
        name = str(getattr(blob, 'name', '') or '')
        if not name or name.endswith('/'):
            continue
        raw_updated = getattr(blob, 'updated', None)
        if isinstance(raw_updated, datetime):
            if raw_updated.tzinfo is None:
                updated = raw_updated.replace(tzinfo=dt_timezone.utc)
            else:
                updated = raw_updated.astimezone(dt_timezone.utc)
        else:
            updated = datetime.now(dt_timezone.utc)

        raw_size = getattr(blob, 'size', 0)
        size = int(raw_size) if raw_size is not None else 0
        content_type = (
            str(getattr(blob, 'content_type', None) or '')
            or mimetypes.guess_type(name)[0]
            or 'application/octet-stream'
        )
        items.append(
            GCSBlobInfo(
                name=name,
                size=size,
                updated=updated,
                content_type=content_type,
            )
        )
    return items


def blob_exists(blob_path: str) -> bool:
    normalized = _normalize_blob_path(blob_path)
    blob = _get_bucket().blob(normalized)
    return bool(blob.exists())
