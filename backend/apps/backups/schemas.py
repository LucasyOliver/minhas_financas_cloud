from datetime import datetime
from typing import Literal

from ninja import Schema
from pydantic import Field

SyncProvider = Literal['none', 'local_folder', 'rclone']
SyncState = Literal[
    'not_configured',
    'up_to_date',
    'remote_newer',
    'local_newer',
    'diverged',
    'error',
]


class BackupInfoOut(Schema):
    database_path: str
    attachments_dir: str
    backups_dir: str
    database_size_bytes: int
    attachments_count: int
    backups_count: int
    database_engine: str = 'sqlite'
    storage_backend: str = 'local'


class LocalBackupOut(Schema):
    filename: str
    size_bytes: int
    created_at: datetime
    is_safety_backup: bool


class RestoreBackupOut(Schema):
    status: str
    safety_backup_filename: str
    restored_attachments_count: int
    restored_at: datetime
    source_format: str = 'sqlite'
    imported_records: dict[str, int] | None = None


class SyncConfigIn(Schema):
    provider: SyncProvider = 'none'
    provider_label: str = 'Google Drive'
    sync_folder_path: str | None = None
    rclone_remote: str | None = None
    device_name: str | None = None
    auto_backup_on_close: bool = False
    auto_check_on_startup: bool = True
    keep_last_n: int = Field(default=10, ge=1, le=100)


class SyncConfigOut(Schema):
    provider: SyncProvider = 'none'
    provider_label: str = 'Google Drive'
    sync_folder_path: str | None = None
    rclone_remote: str | None = None
    device_name: str
    auto_backup_on_close: bool = False
    auto_check_on_startup: bool = True
    keep_last_n: int = 10
    last_synced_at: datetime | None = None
    last_synced_filename: str | None = None
    last_synced_sha256: str | None = None


class RemoteBackupOut(Schema):
    filename: str
    size_bytes: int
    created_at: datetime | None = None
    device_name: str | None = None
    db_sha256: str | None = None
    attachments_count: int | None = None


class SyncStatusOut(Schema):
    state: SyncState
    message: str
    rclone_available: bool
    latest_remote: RemoteBackupOut | None = None
    remote_backups_count: int
    config: SyncConfigOut


class SyncActionOut(Schema):
    status: str
    filename: str
    size_bytes: int
    device_name: str
    synced_at: datetime
    message: str


class SyncPullIn(Schema):
    filename: str | None = None
