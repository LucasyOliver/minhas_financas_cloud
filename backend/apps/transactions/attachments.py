import mimetypes
import re
from datetime import date
from pathlib import Path, PurePosixPath
from uuid import uuid4

from core.exceptions import DomainError
from django.conf import settings
from django.http import FileResponse, HttpResponse
from django.utils import timezone
from ninja import UploadedFile

from apps.backups import cloud_storage

ALLOWED_EXTENSIONS = frozenset({'pdf', 'png', 'jpg', 'jpeg', 'webp'})
MAX_ATTACHMENT_SIZE_BYTES = 10 * 1024 * 1024  # 10 MB

_SAFE_CHARS_RE = re.compile(r'[^A-Za-z0-9._-]+')
_UUID_PREFIX_RE = re.compile(r'^[0-9a-f]{32}_(.+)$')


def _get_attachments_base_dir() -> Path:
    base_dir = Path(settings.ATTACHMENTS_DIR).resolve()
    base_dir.mkdir(parents=True, exist_ok=True)
    return base_dir


def sanitize_filename(raw_name: str | None) -> tuple[str, str]:
    if not raw_name:
        raise DomainError(
            detail='Nome do arquivo de comprovante é obrigatório.',
            code='INVALID_ATTACHMENT_NAME',
            status_code=400,
        )

    basename = Path(raw_name).name.strip()
    if not basename or basename in {'.', '..'}:
        raise DomainError(
            detail='Nome do arquivo de comprovante inválido.',
            code='INVALID_ATTACHMENT_NAME',
            status_code=400,
        )

    ext = Path(basename).suffix.lower().lstrip('.')
    if ext not in ALLOWED_EXTENSIONS:
        allowed = ', '.join(sorted(ALLOWED_EXTENSIONS))
        raise DomainError(
            detail=(
                f'Formato de arquivo não permitido (.{ext or "sem extensão"}).'
                f' Formatos aceitos: {allowed}.'
            ),
            code='INVALID_ATTACHMENT_TYPE',
            status_code=400,
        )

    raw_stem = Path(basename).stem
    safe_stem = _SAFE_CHARS_RE.sub('_', raw_stem).strip('._-')
    if not safe_stem:
        safe_stem = 'comprovante'
    safe_stem = safe_stem[:80]
    safe_name = f'{safe_stem}.{ext}'
    return safe_name, ext


def extract_display_filename(relative_path: str | None) -> str | None:
    if not relative_path:
        return None
    basename = Path(relative_path).name
    match = _UUID_PREFIX_RE.match(basename)
    if match:
        return match.group(1)
    return basename


def _normalize_relative_attachment_path(relative_path: str) -> str:
    raw = (relative_path or '').strip()
    if not raw or '\x00' in raw or '\\' in raw or raw.startswith('/'):
        raise DomainError(
            detail='Caminho de comprovante inválido.',
            code='INVALID_ATTACHMENT_PATH',
            status_code=400,
        )
    posix = PurePosixPath(raw)
    if (
        not posix.parts
        or any(part in {'', '.', '..'} for part in posix.parts)
        or ':' in posix.parts[0]
    ):
        raise DomainError(
            detail='Caminho de comprovante inválido.',
            code='INVALID_ATTACHMENT_PATH',
            status_code=400,
        )
    return posix.as_posix()


def _gcs_blob_path(relative_path: str) -> str:
    normalized = _normalize_relative_attachment_path(relative_path)
    return f'attachments/{normalized}'


def resolve_attachment_path(relative_path: str) -> Path:
    base_dir = _get_attachments_base_dir()
    candidate = (base_dir / relative_path).resolve()
    if not candidate.is_relative_to(base_dir) or candidate == base_dir:
        raise DomainError(
            detail='Caminho de comprovante inválido.',
            code='INVALID_ATTACHMENT_PATH',
            status_code=400,
        )
    if not candidate.is_file():
        raise DomainError(
            detail='Arquivo de comprovante não encontrado.',
            code='ATTACHMENT_NOT_FOUND',
            status_code=404,
        )
    return candidate


def save_attachment(
    profile_id: int,
    uploaded_file: UploadedFile,
    ref_date: date | None = None,
) -> str:
    safe_name, _ = sanitize_filename(uploaded_file.name)

    declared_size = getattr(uploaded_file, 'size', None)
    if declared_size is not None and declared_size > MAX_ATTACHMENT_SIZE_BYTES:
        raise DomainError(
            detail='O arquivo excede o tamanho máximo permitido de 10 MB.',
            code='ATTACHMENT_TOO_LARGE',
            status_code=400,
        )

    target_date = ref_date or timezone.localdate()
    relative_dir = Path(
        str(profile_id),
        f'{target_date.year:04d}',
        f'{target_date.month:02d}',
    )
    stored_filename = f'{uuid4().hex}_{safe_name}'
    relative_path = (relative_dir / stored_filename).as_posix()

    if cloud_storage.is_gcs_enabled():
        buffer = bytearray()
        for chunk in uploaded_file.chunks():
            buffer.extend(chunk)
            if len(buffer) > MAX_ATTACHMENT_SIZE_BYTES:
                raise DomainError(
                    detail=(
                        'O arquivo excede o tamanho máximo permitido de 10 MB.'
                    ),
                    code='ATTACHMENT_TOO_LARGE',
                    status_code=400,
                )
        if len(buffer) == 0:
            raise DomainError(
                detail='O arquivo de comprovante está vazio.',
                code='EMPTY_ATTACHMENT',
                status_code=400,
            )
        content_type, _ = mimetypes.guess_type(safe_name)
        cloud_storage.upload_bytes(
            _gcs_blob_path(relative_path),
            bytes(buffer),
            content_type=content_type or 'application/octet-stream',
        )
        return relative_path

    base_dir = _get_attachments_base_dir()
    target_path = (base_dir / relative_path).resolve()
    if not target_path.is_relative_to(base_dir):
        raise DomainError(
            detail='Caminho de destino inválido para o comprovante.',
            code='INVALID_ATTACHMENT_PATH',
            status_code=400,
        )

    target_path.parent.mkdir(parents=True, exist_ok=True)
    written_bytes = 0
    try:
        with target_path.open('wb') as dest:
            for chunk in uploaded_file.chunks():
                written_bytes += len(chunk)
                if written_bytes > MAX_ATTACHMENT_SIZE_BYTES:
                    raise DomainError(
                        detail=(
                            'O arquivo excede o tamanho máximo permitido '
                            'de 10 MB.'
                        ),
                        code='ATTACHMENT_TOO_LARGE',
                        status_code=400,
                    )
                dest.write(chunk)
    except Exception:
        target_path.unlink(missing_ok=True)
        raise

    if written_bytes == 0:
        target_path.unlink(missing_ok=True)
        raise DomainError(
            detail='O arquivo de comprovante está vazio.',
            code='EMPTY_ATTACHMENT',
            status_code=400,
        )

    return relative_path


def delete_attachment_file(relative_path: str | None) -> None:
    if not relative_path:
        return
    if cloud_storage.is_gcs_enabled():
        try:
            blob_path = _gcs_blob_path(relative_path)
        except DomainError:
            return
        cloud_storage.delete_blob(blob_path)
        return
    base_dir = _get_attachments_base_dir()
    candidate = (base_dir / relative_path).resolve()
    if not candidate.is_relative_to(base_dir) or candidate == base_dir:
        return
    candidate.unlink(missing_ok=True)


def build_attachment_response(
    relative_path: str,
) -> FileResponse | HttpResponse:
    if cloud_storage.is_gcs_enabled():
        normalized = _normalize_relative_attachment_path(relative_path)
        try:
            data, content_type = cloud_storage.download_bytes(
                f'attachments/{normalized}'
            )
        except FileNotFoundError as exc:
            raise DomainError(
                detail='Arquivo de comprovante não encontrado.',
                code='ATTACHMENT_NOT_FOUND',
                status_code=404,
            ) from exc

        guessed_type, _ = mimetypes.guess_type(normalized)
        resolved_type = (
            guessed_type
            if (
                guessed_type
                and (
                    not content_type
                    or content_type == 'application/octet-stream'
                )
            )
            else (content_type or 'application/octet-stream')
        )
        display_name = (
            extract_display_filename(normalized)
            or PurePosixPath(normalized).name
        )
        safe_header_name = (
            display_name.replace('"', '').replace('\r', '').replace('\n', '')
        )
        response = HttpResponse(data, content_type=resolved_type)
        response['Content-Disposition'] = (
            f'inline; filename="{safe_header_name}"'
        )
        return response

    path = resolve_attachment_path(relative_path)
    content_type, _ = mimetypes.guess_type(str(path))
    display_name = extract_display_filename(relative_path) or path.name
    return FileResponse(
        path.open('rb'),
        content_type=content_type or 'application/octet-stream',
        as_attachment=False,
        filename=display_name,
    )
