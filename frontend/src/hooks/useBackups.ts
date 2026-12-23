import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { backupsApi } from '@/api/backups';
import type { SyncConfigIn } from '@/types/backups';

export const BACKUPS_QUERY_KEY = ['backups'] as const;
export const BACKUP_INFO_QUERY_KEY = ['backups', 'info'] as const;
export const LOCAL_BACKUPS_QUERY_KEY = ['backups', 'local'] as const;
export const SYNC_CONFIG_QUERY_KEY = ['backups', 'sync', 'config'] as const;
export const SYNC_STATUS_QUERY_KEY = ['backups', 'sync', 'status'] as const;
export const REMOTE_BACKUPS_QUERY_KEY = ['backups', 'sync', 'remote'] as const;

export function useBackupInfo() {
  return useQuery({
    queryKey: BACKUP_INFO_QUERY_KEY,
    queryFn: () => backupsApi.getInfo(),
  });
}

export function useLocalBackups() {
  return useQuery({
    queryKey: LOCAL_BACKUPS_QUERY_KEY,
    queryFn: () => backupsApi.listLocal(),
  });
}

export function useCreateLocalBackup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => backupsApi.createLocal(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: BACKUPS_QUERY_KEY });
    },
  });
}

export function useDeleteLocalBackup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (filename: string) => backupsApi.deleteLocal(filename),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: BACKUPS_QUERY_KEY });
    },
  });
}

export function useRestoreBackupFromFile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => backupsApi.restoreFromFile(file),
    onSuccess: () => {
      queryClient.invalidateQueries();
    },
  });
}

export function useRestoreBackupFromLocal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (filename: string) => backupsApi.restoreFromLocal(filename),
    onSuccess: () => {
      queryClient.invalidateQueries();
    },
  });
}

export function useSyncConfig() {
  return useQuery({
    queryKey: SYNC_CONFIG_QUERY_KEY,
    queryFn: () => backupsApi.getSyncConfig(),
  });
}

export function useUpdateSyncConfig() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: SyncConfigIn) => backupsApi.updateSyncConfig(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: BACKUPS_QUERY_KEY });
    },
  });
}

export function useSyncStatus(options?: {
  enabled?: boolean;
  refetchInterval?: number | false;
}) {
  return useQuery({
    queryKey: SYNC_STATUS_QUERY_KEY,
    queryFn: () => backupsApi.getSyncStatus(),
    enabled: options?.enabled ?? true,
    refetchInterval: options?.refetchInterval ?? false,
    staleTime: 60_000,
    retry: false,
  });
}

export function useRemoteBackups(enabled = true) {
  return useQuery({
    queryKey: REMOTE_BACKUPS_QUERY_KEY,
    queryFn: () => backupsApi.listRemoteBackups(),
    enabled,
    retry: false,
  });
}

export function usePushCloudBackup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => backupsApi.pushCloudBackup(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: BACKUPS_QUERY_KEY });
    },
  });
}

export function usePullCloudBackup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (filename?: string | null) =>
      backupsApi.pullCloudBackup({ filename: filename ?? null }),
    onSuccess: () => {
      queryClient.invalidateQueries();
    },
  });
}
