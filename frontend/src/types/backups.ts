export interface BackupInfoOut {
  database_path: string;
  attachments_dir: string;
  backups_dir: string;
  database_size_bytes: number;
  attachments_count: number;
  backups_count: number;
}

export interface LocalBackupOut {
  filename: string;
  size_bytes: number;
  created_at: string;
  is_safety_backup: boolean;
}

export interface RestoreBackupOut {
  status: string;
  safety_backup_filename: string;
  restored_attachments_count: number;
  restored_at: string;
}

export type SyncProvider = 'none' | 'local_folder' | 'rclone';

export type SyncState =
  | 'not_configured'
  | 'up_to_date'
  | 'remote_newer'
  | 'local_newer'
  | 'diverged'
  | 'error';

export interface SyncConfigOut {
  provider: SyncProvider;
  provider_label: string;
  sync_folder_path: string | null;
  rclone_remote: string | null;
  device_name: string;
  auto_backup_on_close: boolean;
  auto_check_on_startup: boolean;
  keep_last_n: number;
  last_synced_at: string | null;
  last_synced_filename: string | null;
  last_synced_sha256: string | null;
}

export interface SyncConfigIn {
  provider: SyncProvider;
  provider_label: string;
  sync_folder_path: string | null;
  rclone_remote: string | null;
  device_name: string;
  auto_backup_on_close: boolean;
  auto_check_on_startup: boolean;
  keep_last_n: number;
}

export interface RemoteBackupOut {
  filename: string;
  size_bytes: number;
  created_at: string | null;
  device_name: string | null;
  db_sha256: string | null;
  attachments_count: number | null;
}

export interface SyncStatusOut {
  state: SyncState;
  message: string;
  rclone_available: boolean;
  latest_remote: RemoteBackupOut | null;
  remote_backups_count: number;
  config: SyncConfigOut;
}

export interface SyncPushOut {
  status: string;
  filename: string;
  size_bytes: number;
  device_name: string;
  synced_at: string;
  message: string;
}

export interface SyncPullIn {
  filename?: string | null;
}
