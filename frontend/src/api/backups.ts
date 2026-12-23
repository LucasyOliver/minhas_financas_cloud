import { apiRequest } from '@/api/client';
import type {
  BackupInfoOut,
  LocalBackupOut,
  RemoteBackupOut,
  RestoreBackupOut,
  SyncConfigIn,
  SyncConfigOut,
  SyncPullIn,
  SyncPushOut,
  SyncStatusOut,
} from '@/types/backups';

export const backupsApi = {
  getInfo: () => apiRequest<BackupInfoOut>('/backups/info'),

  getExportUrl: () => '/api/v1/backups/export',

  listLocal: () => apiRequest<LocalBackupOut[]>('/backups/local'),

  createLocal: () =>
    apiRequest<LocalBackupOut>('/backups/local', {
      method: 'POST',
    }),

  getLocalDownloadUrl: (filename: string) =>
    `/api/v1/backups/local/${encodeURIComponent(filename)}`,

  deleteLocal: (filename: string) =>
    apiRequest<void>(`/backups/local/${encodeURIComponent(filename)}`, {
      method: 'DELETE',
    }),

  restoreFromFile: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return apiRequest<RestoreBackupOut>('/backups/restore', {
      method: 'POST',
      body: formData,
    });
  },

  restoreFromLocal: (filename: string) =>
    apiRequest<RestoreBackupOut>(
      `/backups/local/${encodeURIComponent(filename)}/restore`,
      {
        method: 'POST',
      },
    ),

  getSyncConfig: () => apiRequest<SyncConfigOut>('/backups/sync/config'),

  updateSyncConfig: (payload: SyncConfigIn) =>
    apiRequest<SyncConfigOut>('/backups/sync/config', {
      method: 'PUT',
      body: payload,
    }),

  getSyncStatus: () => apiRequest<SyncStatusOut>('/backups/sync/status'),

  listRemoteBackups: () => apiRequest<RemoteBackupOut[]>('/backups/sync/remote'),

  pushCloudBackup: () =>
    apiRequest<SyncPushOut>('/backups/sync/push', {
      method: 'POST',
    }),

  pullCloudBackup: (payload?: SyncPullIn) =>
    apiRequest<RestoreBackupOut>('/backups/sync/pull', {
      method: 'POST',
      body: payload ?? {},
    }),
};
