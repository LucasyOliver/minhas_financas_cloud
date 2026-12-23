from django.http import FileResponse, HttpRequest, HttpResponse
from ninja import File, Router, Status, UploadedFile

from apps.backups import cloud_storage, services, sync
from apps.backups.schemas import (
    BackupInfoOut,
    LocalBackupOut,
    RemoteBackupOut,
    RestoreBackupOut,
    SyncActionOut,
    SyncConfigIn,
    SyncConfigOut,
    SyncPullIn,
    SyncStatusOut,
)

router = Router(tags=['Backups'])


@router.get('/info', response=BackupInfoOut)
def get_backup_info(request: HttpRequest):
    return services.get_backup_info()


@router.get('/export')
def export_backup(request: HttpRequest):
    content, filename = services.export_backup_stream()
    response = HttpResponse(content, content_type='application/zip')
    response['Content-Disposition'] = f'attachment; filename="{filename}"'
    return response


@router.get('/local', response=list[LocalBackupOut])
def list_local_backups(request: HttpRequest):
    return services.list_local_backups()


@router.post('/local', response={201: LocalBackupOut})
def create_local_backup(request: HttpRequest):
    created = services.create_local_backup()
    return Status(201, created)


@router.get('/local/{filename}')
def download_local_backup(request: HttpRequest, filename: str):
    if cloud_storage.is_gcs_enabled():
        content, safe_name = services.read_local_backup_bytes(filename)
        response = HttpResponse(content, content_type='application/zip')
        response['Content-Disposition'] = f'attachment; filename="{safe_name}"'
        return response

    backup_path = services.get_local_backup_path(filename)
    return FileResponse(
        backup_path.open('rb'),
        content_type='application/zip',
        as_attachment=True,
        filename=backup_path.name,
    )


@router.post('/local/{filename}/restore', response=RestoreBackupOut)
def restore_local_backup(request: HttpRequest, filename: str):
    return services.restore_local_backup(filename)


@router.delete('/local/{filename}', response={204: None})
def delete_local_backup(request: HttpRequest, filename: str):
    services.delete_local_backup(filename)
    return Status(204, None)


@router.post('/restore', response=RestoreBackupOut)
def restore_uploaded_backup(
    request: HttpRequest,
    file: UploadedFile = File(...),
):
    return services.restore_backup_from_upload(file)


@router.get('/sync/config', response=SyncConfigOut)
def get_sync_config(request: HttpRequest):
    return sync.get_sync_config()


@router.put('/sync/config', response=SyncConfigOut)
def update_sync_config(request: HttpRequest, payload: SyncConfigIn):
    return sync.update_sync_config(payload)


@router.get('/sync/status', response=SyncStatusOut)
def get_sync_status(request: HttpRequest):
    return sync.get_sync_status()


@router.get('/sync/remote', response=list[RemoteBackupOut])
def list_remote_backups(request: HttpRequest):
    return sync.list_remote_backups()


@router.post('/sync/push', response=SyncActionOut)
def push_cloud_backup(request: HttpRequest):
    return sync.push_backup_to_cloud()


@router.post('/sync/pull', response=RestoreBackupOut)
def pull_cloud_backup(
    request: HttpRequest,
    payload: SyncPullIn | None = None,
):
    filename = payload.filename if payload is not None else None
    return sync.pull_backup_from_cloud(filename=filename)
