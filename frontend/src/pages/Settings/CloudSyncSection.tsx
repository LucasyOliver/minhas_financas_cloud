import * as React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudOff,
  CloudUpload,
  FileArchive,
  FolderSync,
  HardDrive,
  Info,
  Laptop,
  Loader2,
  Monitor,
  Paperclip,
  RefreshCw,
  Save,
  Smartphone,
  Terminal,
  X,
} from 'lucide-react';

import { useToast } from '@/components/shared/ToastProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Label, Switch } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import {
  usePullCloudBackup,
  usePushCloudBackup,
  useRemoteBackups,
  useSyncConfig,
  useSyncStatus,
  useUpdateSyncConfig,
} from '@/hooks/useBackups';
import { cn } from '@/lib/utils';
import type {
  RemoteBackupOut,
  RestoreBackupOut,
  SyncConfigIn,
  SyncProvider,
  SyncState,
} from '@/types/backups';
import { ApiError } from '@/types/common';

interface CloudPreset {
  id: string;
  label: string;
  chipLabel: string;
  provider: SyncProvider;
  providerLabel: string;
  placeholder: string;
  examples: {
    ubuntu: string;
    windows: string;
    android: string;
  };
  tip: string;
}

const CLOUD_PRESETS: CloudPreset[] = [
  {
    id: 'google-drive',
    label: 'Google Drive',
    chipLabel: 'Google Drive',
    provider: 'local_folder',
    providerLabel: 'Google Drive',
    placeholder: '/home/usuario/GoogleDrive/MinhasFinancas',
    examples: {
      ubuntu: '~/GoogleDrive/MinhasFinancas (via GNOME Online Accounts ou Insync)',
      windows: 'G:\\Meu Drive\\MinhasFinancas (Google Drive para Desktop)',
      android: 'App DriveSync / Autosync sincronizando a pasta MinhasFinancas',
    },
    tip: 'Ideal quando a pasta do Google Drive já está sincronizada no sistema operacional.',
  },
  {
    id: 'onedrive',
    label: 'OneDrive',
    chipLabel: 'OneDrive',
    provider: 'local_folder',
    providerLabel: 'OneDrive',
    placeholder: '/home/usuario/OneDrive/MinhasFinancas',
    examples: {
      ubuntu: '~/OneDrive/MinhasFinancas (via onedrive client ou rclone mount)',
      windows: 'C:\\Users\\SeuUsuario\\OneDrive\\MinhasFinancas',
      android: 'App OneSync sincronizando a pasta MinhasFinancas',
    },
    tip: 'No Windows, o OneDrive sincroniza automaticamente em segundo plano.',
  },
  {
    id: 'dropbox',
    label: 'Dropbox',
    chipLabel: 'Dropbox',
    provider: 'local_folder',
    providerLabel: 'Dropbox',
    placeholder: '/home/usuario/Dropbox/MinhasFinancas',
    examples: {
      ubuntu: '~/Dropbox/MinhasFinancas',
      windows: 'C:\\Users\\SeuUsuario\\Dropbox\\MinhasFinancas',
      android: 'App Dropsync sincronizando a pasta MinhasFinancas',
    },
    tip: 'Cliente oficial leve para Linux e Windows, com versionamento automático.',
  },
  {
    id: 'syncthing',
    label: 'Syncthing / Pasta local',
    chipLabel: 'Syncthing / Pasta local',
    provider: 'local_folder',
    providerLabel: 'Syncthing / Pasta local',
    placeholder: '/home/usuario/Sync/MinhasFinancas',
    examples: {
      ubuntu: '~/Sync/MinhasFinancas',
      windows: 'C:\\Users\\SeuUsuario\\Sync\\MinhasFinancas',
      android: '/storage/emulated/0/Sync/MinhasFinancas (Syncthing-Fork)',
    },
    tip: 'Sincronização ponto-a-ponto privada entre PC e Android sem depender de nuvem externa.',
  },
  {
    id: 'rclone',
    label: 'rclone — 70+ nuvens',
    chipLabel: 'rclone — 70+ nuvens',
    provider: 'rclone',
    providerLabel: 'rclone',
    placeholder: 'gdrive:MinhasFinancas',
    examples: {
      ubuntu: 'gdrive:MinhasFinancas ou onedrive:Backups/MinhasFinancas',
      windows: 'gdrive:MinhasFinancas (configure uma vez com "rclone config")',
      android: 'Termux + rclone: gdrive:MinhasFinancas',
    },
    tip: 'Conecta direto ao Google Drive, OneDrive, S3, Mega, Nextcloud, Proton Drive e 70+ provedores sem manter cópia montada.',
  },
];

type PullTarget =
  | { mode: 'latest'; backup: RemoteBackupOut | null }
  | { mode: 'specific'; backup: RemoteBackupOut };

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;

  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  const formatted = new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: value < 10 ? 2 : 1,
    maximumFractionDigits: value < 10 ? 2 : 1,
  }).format(value);

  return `${formatted} ${units[unitIndex]}`;
}

function formatDateTimeBR(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    return err.message;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

function getStatusBadgeConfig(state: SyncState | undefined): {
  label: string;
  variant: 'success' | 'default' | 'warning' | 'destructive' | 'secondary';
} {
  switch (state) {
    case 'up_to_date':
      return { label: 'Sincronizado', variant: 'success' };
    case 'remote_newer':
      return { label: 'Atualização na nuvem', variant: 'default' };
    case 'local_newer':
      return { label: 'Alterações locais', variant: 'warning' };
    case 'diverged':
      return { label: 'Divergência', variant: 'destructive' };
    case 'error':
      return { label: 'Erro', variant: 'destructive' };
    case 'not_configured':
    default:
      return { label: 'Não configurado', variant: 'secondary' };
  }
}

export function CloudSyncSection() {
  const { toast } = useToast();

  const {
    data: config,
    isLoading: configLoading,
    isError: configError,
    error: configErrorObj,
    refetch: refetchConfig,
  } = useSyncConfig();

  const {
    data: syncStatus,
    isLoading: statusLoading,
    isFetching: statusFetching,
    refetch: refetchStatus,
  } = useSyncStatus();

  const isConfigured = (config?.provider ?? 'none') !== 'none';

  const {
    data: remoteBackups = [],
    isLoading: remoteLoading,
    isError: remoteError,
    error: remoteErrorObj,
    refetch: refetchRemote,
  } = useRemoteBackups(isConfigured);

  const updateConfigMutation = useUpdateSyncConfig();
  const pushMutation = usePushCloudBackup();
  const pullMutation = usePullCloudBackup();

  // Form state
  const [provider, setProvider] = React.useState<SyncProvider>('none');
  const [providerLabel, setProviderLabel] = React.useState<string>('');
  const [syncFolderPath, setSyncFolderPath] = React.useState<string>('');
  const [rcloneRemote, setRcloneRemote] = React.useState<string>('');
  const [deviceName, setDeviceName] = React.useState<string>('');
  const [keepLastN, setKeepLastN] = React.useState<number>(10);
  const [autoBackupOnClose, setAutoBackupOnClose] = React.useState<boolean>(false);
  const [autoCheckOnStartup, setAutoCheckOnStartup] = React.useState<boolean>(true);
  const [selectedPresetId, setSelectedPresetId] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);

  // Pull confirmation dialog & feedback state
  const [pullTarget, setPullTarget] = React.useState<PullTarget | null>(null);
  const [pullError, setPullError] = React.useState<string | null>(null);
  const [lastPullResult, setLastPullResult] =
    React.useState<RestoreBackupOut | null>(null);

  // Sync form fields whenever server config arrives/updates
  React.useEffect(() => {
    if (!config) return;
    setProvider(config.provider);
    setProviderLabel(config.provider_label ?? '');
    setSyncFolderPath(config.sync_folder_path ?? '');
    setRcloneRemote(config.rclone_remote ?? '');
    setDeviceName(config.device_name ?? '');
    setKeepLastN(config.keep_last_n || 10);
    setAutoBackupOnClose(Boolean(config.auto_backup_on_close));
    setAutoCheckOnStartup(Boolean(config.auto_check_on_startup));

    const matchedPreset = CLOUD_PRESETS.find(
      (preset) =>
        preset.provider === config.provider &&
        preset.providerLabel.toLowerCase() ===
          (config.provider_label ?? '').toLowerCase(),
    );
    setSelectedPresetId(matchedPreset?.id ?? null);
  }, [config]);

  const activePreset = React.useMemo(
    () => CLOUD_PRESETS.find((preset) => preset.id === selectedPresetId) ?? null,
    [selectedPresetId],
  );

  const hasUnsavedChanges = React.useMemo(() => {
    if (!config) return false;
    return (
      provider !== config.provider ||
      providerLabel.trim() !== (config.provider_label ?? '').trim() ||
      syncFolderPath.trim() !== (config.sync_folder_path ?? '').trim() ||
      rcloneRemote.trim() !== (config.rclone_remote ?? '').trim() ||
      deviceName.trim() !== (config.device_name ?? '').trim() ||
      keepLastN !== config.keep_last_n ||
      autoBackupOnClose !== config.auto_backup_on_close ||
      autoCheckOnStartup !== config.auto_check_on_startup
    );
  }, [
    config,
    provider,
    providerLabel,
    syncFolderPath,
    rcloneRemote,
    deviceName,
    keepLastN,
    autoBackupOnClose,
    autoCheckOnStartup,
  ]);

  const statusBadge = getStatusBadgeConfig(syncStatus?.state);
  const rcloneAvailable = syncStatus?.rclone_available ?? false;
  const latestRemote = syncStatus?.latest_remote ?? null;

  const isBusy =
    updateConfigMutation.isPending ||
    pushMutation.isPending ||
    pullMutation.isPending;

  const handleSelectPreset = (preset: CloudPreset) => {
    setFormError(null);
    setSelectedPresetId(preset.id);
    setProvider(preset.provider);
    setProviderLabel(preset.providerLabel);
  };

  const handleProviderChange = (nextProvider: SyncProvider) => {
    setFormError(null);
    setProvider(nextProvider);
    if (nextProvider === 'none') {
      setSelectedPresetId(null);
      setProviderLabel('');
    } else if (nextProvider === 'rclone') {
      setSelectedPresetId('rclone');
      if (!providerLabel.trim() || providerLabel === 'Pasta Sincronizada') {
        setProviderLabel('rclone');
      }
    } else if (nextProvider === 'local_folder') {
      if (selectedPresetId === 'rclone') {
        setSelectedPresetId(null);
      }
      if (!providerLabel.trim() || providerLabel === 'rclone') {
        setProviderLabel('Pasta Sincronizada');
      }
    }
  };

  const handleSaveConfig = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (provider === 'local_folder' && !syncFolderPath.trim()) {
      setFormError('Informe o caminho da pasta sincronizada na nuvem.');
      return;
    }

    if (provider === 'rclone' && !rcloneRemote.trim()) {
      setFormError(
        'Informe o destino rclone (ex.: gdrive:MinhasFinancas).',
      );
      return;
    }

    const sanitizedKeep = Math.min(
      100,
      Math.max(1, Number.isFinite(keepLastN) ? Math.round(keepLastN) : 10),
    );

    const payload: SyncConfigIn = {
      provider,
      provider_label:
        provider === 'none'
          ? ''
          : providerLabel.trim() ||
            (provider === 'rclone' ? 'rclone' : 'Pasta Sincronizada'),
      sync_folder_path:
        provider === 'local_folder' ? syncFolderPath.trim() : syncFolderPath.trim() || null,
      rclone_remote:
        provider === 'rclone' ? rcloneRemote.trim() : rcloneRemote.trim() || null,
      device_name: deviceName.trim() || 'Meu-Dispositivo',
      auto_backup_on_close: autoBackupOnClose,
      auto_check_on_startup: autoCheckOnStartup,
      keep_last_n: sanitizedKeep,
    };

    try {
      await updateConfigMutation.mutateAsync(payload);
      toast.success(
        'Configuração de nuvem salva',
        provider === 'none'
          ? 'Sincronização em nuvem desativada.'
          : `Sincronização configurada com ${payload.provider_label}.`,
      );
    } catch (err) {
      const msg = getErrorMessage(
        err,
        'Não foi possível salvar a configuração de sincronização.',
      );
      setFormError(msg);
      toast.error('Erro ao salvar configuração', msg);
    }
  };

  const handlePushNow = async () => {
    try {
      const result = await pushMutation.mutateAsync();
      toast.success(
        'Backup enviado para a nuvem',
        result.message ||
          `Arquivo "${result.filename}" (${formatBytes(result.size_bytes)}) sincronizado com sucesso.`,
        5500,
      );
    } catch (err) {
      toast.error(
        'Falha ao enviar para a nuvem',
        getErrorMessage(err, 'Não foi possível enviar o backup para a nuvem.'),
        5500,
      );
    }
  };

  const handleOpenPullLatest = () => {
    setPullError(null);
    setPullTarget({ mode: 'latest', backup: latestRemote });
  };

  const handleOpenPullSpecific = (backup: RemoteBackupOut) => {
    setPullError(null);
    setPullTarget({ mode: 'specific', backup });
  };

  const handleClosePullDialog = (open: boolean) => {
    if (!open && !pullMutation.isPending) {
      setPullTarget(null);
      setPullError(null);
    }
  };

  const handleConfirmPull = async () => {
    if (!pullTarget) return;
    setPullError(null);

    const filename =
      pullTarget.mode === 'specific' ? pullTarget.backup.filename : null;

    try {
      const result = await pullMutation.mutateAsync(filename);
      setLastPullResult(result);
      setPullTarget(null);
      toast.success(
        'Backup da nuvem importado',
        `Backup de segurança salvo em ${result.safety_backup_filename}. Todos os dados foram recarregados.`,
        6000,
      );
    } catch (err) {
      const msg = getErrorMessage(
        err,
        'Não foi possível importar o backup da nuvem.',
      );
      setPullError(msg);
      toast.error('Falha ao importar da nuvem', msg, 5500);
    }
  };

  const handleRefreshAll = () => {
    void refetchConfig();
    void refetchStatus();
    if (isConfigured) {
      void refetchRemote();
    }
  };

  const pullDialogBackup = pullTarget?.backup ?? null;

  return (
    <section id="cloud-sync" className="scroll-mt-6">
      <Card>
        <CardHeader className="flex-wrap">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
              <Cloud className="h-4 w-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>Sincronização em Nuvem</CardTitle>
                <Badge variant={statusBadge.variant} className="text-[11px]">
                  {statusLoading ? 'Verificando...' : statusBadge.label}
                </Badge>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sincronize seus dados e comprovantes entre Ubuntu, Windows e Android via pasta em nuvem ou rclone.
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={handleRefreshAll}
            disabled={statusFetching}
            title="Verificar status da nuvem agora"
            aria-label="Verificar status da nuvem agora"
          >
            <RefreshCw
              className={cn('h-3.5 w-3.5', statusFetching && 'animate-spin')}
            />
          </Button>
        </CardHeader>

        <CardContent className="space-y-5">
          {/* Banner de importação concluída */}
          {lastPullResult && (
            <div className="flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div className="space-y-0.5 text-xs">
                  <p className="font-semibold text-emerald-900 dark:text-emerald-100">
                    Dados sincronizados da nuvem em{' '}
                    {formatDateTimeBR(lastPullResult.restored_at)}
                  </p>
                  <p>
                    Backup de segurança criado automaticamente:{' '}
                    <span className="font-mono font-medium">
                      {lastPullResult.safety_backup_filename}
                    </span>{' '}
                    ({lastPullResult.restored_attachments_count}{' '}
                    {lastPullResult.restored_attachments_count === 1
                      ? 'comprovante restaurado'
                      : 'comprovantes restaurados'}
                    ).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLastPullResult(null)}
                aria-label="Fechar aviso"
                className="rounded p-1 text-emerald-700 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/50 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Resumo ao vivo do status */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Situação Atual
              </p>
              <p className="mt-1 text-xs font-medium text-slate-800 dark:text-slate-200">
                {syncStatus?.message ||
                  (isConfigured
                    ? 'Sincronização pronta para uso.'
                    : 'Escolha um provedor abaixo para ativar.')}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Última Sincronização
              </p>
              <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                {config?.last_synced_at
                  ? formatDateTimeBR(config.last_synced_at)
                  : 'Nunca sincronizado'}
              </p>
              {config?.last_synced_filename && (
                <p
                  className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400"
                  title={config.last_synced_filename}
                >
                  {config.last_synced_filename}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Mais Recente na Nuvem
              </p>
              {latestRemote ? (
                <>
                  <div className="mt-1 flex items-center gap-1.5">
                    <Laptop className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                    <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {latestRemote.device_name || 'Dispositivo desconhecido'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {formatDateTimeBR(latestRemote.created_at)} &bull;{' '}
                    {formatBytes(latestRemote.size_bytes)}
                  </p>
                </>
              ) : (
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Nenhum backup remoto detectado
                </p>
              )}
            </div>
          </div>

          {/* Presets rápidos de nuvem */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Presets Rápidos de Nuvem
            </h4>
            <div className="flex flex-wrap gap-2">
              {CLOUD_PRESETS.map((preset) => {
                const isSelected = selectedPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer',
                      isSelected
                        ? 'border-blue-500 bg-blue-50 text-blue-700 ring-2 ring-blue-500/20 dark:border-blue-400 dark:bg-blue-950/60 dark:text-blue-300'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800',
                    )}
                  >
                    {preset.provider === 'rclone' ? (
                      <Terminal className="h-3.5 w-3.5" />
                    ) : (
                      <FolderSync className="h-3.5 w-3.5" />
                    )}
                    {preset.chipLabel}
                  </button>
                );
              })}
            </div>

            {/* Exemplos de caminho por sistema operacional */}
            {activePreset && (
              <div className="rounded-xl border border-blue-200/70 bg-blue-50/50 p-3.5 text-xs dark:border-blue-900/50 dark:bg-blue-950/25">
                <div className="mb-2 flex items-center gap-1.5 font-semibold text-blue-900 dark:text-blue-200">
                  <Info className="h-3.5 w-3.5 shrink-0" />
                  <span>Exemplos de caminho para {activePreset.label}</span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div className="rounded-lg bg-white/80 p-2.5 dark:bg-slate-900/70">
                    <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      <Monitor className="h-3 w-3 text-orange-500" />
                      Ubuntu / Linux
                    </div>
                    <p className="break-all font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {activePreset.examples.ubuntu}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white/80 p-2.5 dark:bg-slate-900/70">
                    <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      <Laptop className="h-3 w-3 text-blue-500" />
                      Windows
                    </div>
                    <p className="break-all font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {activePreset.examples.windows}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white/80 p-2.5 dark:bg-slate-900/70">
                    <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      <Smartphone className="h-3 w-3 text-emerald-500" />
                      Android
                    </div>
                    <p className="break-all font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {activePreset.examples.android}
                    </p>
                  </div>
                </div>
                <p className="mt-2 text-[11px] text-blue-800/80 dark:text-blue-300/80">
                  {activePreset.tip}
                </p>
              </div>
            )}
          </div>

          {/* Formulário de Configuração */}
          {configError ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>
                  {getErrorMessage(
                    configErrorObj,
                    'Não foi possível carregar a configuração de nuvem.',
                  )}
                </span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => refetchConfig()}
              >
                Tentar novamente
              </Button>
            </div>
          ) : configLoading ? (
            <div className="space-y-3">
              <div className="h-10 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70" />
              <div className="h-24 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70" />
            </div>
          ) : (
            <form onSubmit={handleSaveConfig} className="space-y-4">
              {formError && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Seletor de Modo */}
              <div>
                <Label className="mb-1.5">Modo de Sincronização</Label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {(
                    [
                      {
                        value: 'none',
                        title: 'Desativado',
                        desc: 'Apenas backups locais',
                        Icon: CloudOff,
                      },
                      {
                        value: 'local_folder',
                        title: 'Pasta Sincronizada',
                        desc: 'Drive, OneDrive, Dropbox, Syncthing',
                        Icon: FolderSync,
                      },
                      {
                        value: 'rclone',
                        title: 'rclone',
                        desc: '70+ nuvens via CLI',
                        Icon: Terminal,
                      },
                    ] as const
                  ).map(({ value, title, desc, Icon }) => {
                    const active = provider === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => handleProviderChange(value)}
                        className={cn(
                          'flex items-start gap-2.5 rounded-xl border p-3 text-left transition-all cursor-pointer',
                          active
                            ? 'border-blue-500 bg-blue-50/60 ring-2 ring-blue-500/20 dark:border-blue-400 dark:bg-blue-950/40'
                            : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/60',
                        )}
                      >
                        <Icon
                          className={cn(
                            'mt-0.5 h-4 w-4 shrink-0',
                            active
                              ? 'text-blue-600 dark:text-blue-400'
                              : 'text-slate-400 dark:text-slate-500',
                          )}
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {title}
                            </span>
                            {value === 'rclone' && (
                              <Badge
                                variant={rcloneAvailable ? 'success' : 'secondary'}
                                className="px-1.5 py-0 text-[10px]"
                              >
                                {rcloneAvailable ? 'Disponível' : 'Não instalado'}
                              </Badge>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {desc}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Campos condicionais do destino */}
              {provider === 'local_folder' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <Label htmlFor="sync-folder-path" className="mb-1.5">
                      Caminho da Pasta Sincronizada *
                    </Label>
                    <Input
                      id="sync-folder-path"
                      value={syncFolderPath}
                      onChange={(e) => setSyncFolderPath(e.target.value)}
                      placeholder={
                        activePreset?.provider === 'local_folder'
                          ? activePreset.placeholder
                          : '/home/usuario/GoogleDrive/MinhasFinancas'
                      }
                      className="font-mono text-xs"
                    />
                  </div>
                  <div>
                    <Label htmlFor="sync-provider-label" className="mb-1.5">
                      Nome do Provedor
                    </Label>
                    <Input
                      id="sync-provider-label"
                      value={providerLabel}
                      onChange={(e) => setProviderLabel(e.target.value)}
                      placeholder="Ex.: Google Drive"
                    />
                  </div>
                </div>
              )}

              {provider === 'rclone' && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label htmlFor="sync-rclone-remote">
                      Destino rclone (remote:pasta) *
                    </Label>
                    <Badge
                      variant={rcloneAvailable ? 'success' : 'secondary'}
                      className="text-[11px]"
                    >
                      {rcloneAvailable
                        ? 'rclone detectado no sistema'
                        : 'rclone não encontrado no PATH'}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <Input
                        id="sync-rclone-remote"
                        value={rcloneRemote}
                        onChange={(e) => setRcloneRemote(e.target.value)}
                        placeholder="gdrive:MinhasFinancas"
                        className="font-mono text-xs"
                      />
                    </div>
                    <div>
                      <Input
                        id="sync-rclone-label"
                        value={providerLabel}
                        onChange={(e) => setProviderLabel(e.target.value)}
                        placeholder="Ex.: Google Drive (rclone)"
                        aria-label="Rótulo do provedor rclone"
                      />
                    </div>
                  </div>
                  {!rcloneAvailable && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-400">
                      Instale o <span className="font-mono">rclone</span> e execute{' '}
                      <span className="font-mono">rclone config</span> no terminal para conectar sua conta de nuvem.
                    </p>
                  )}
                </div>
              )}

              {/* Nome do dispositivo + retenção */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <Label htmlFor="sync-device-name" className="mb-1.5">
                    Nome deste Dispositivo
                  </Label>
                  <Input
                    id="sync-device-name"
                    value={deviceName}
                    onChange={(e) => setDeviceName(e.target.value)}
                    placeholder="Ex.: Ubuntu-Desktop, Windows-PC, Android"
                  />
                </div>
                <div>
                  <Label htmlFor="sync-keep-last-n" className="mb-1.5">
                    Manter últimos backups
                  </Label>
                  <Input
                    id="sync-keep-last-n"
                    type="number"
                    min={1}
                    max={100}
                    value={keepLastN}
                    onChange={(e) => {
                      const val = Number.parseInt(e.target.value, 10);
                      setKeepLastN(Number.isFinite(val) ? val : 10);
                    }}
                  />
                </div>
              </div>

              {/* Switches de automação */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/50">
                  <div>
                    <Label
                      htmlFor="sync-auto-close"
                      className="cursor-pointer text-xs font-semibold text-slate-800 dark:text-slate-200"
                    >
                      Enviar backup automaticamente ao fechar o app desktop
                    </Label>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Garante que o último estado fique salvo na nuvem ao encerrar o aplicativo.
                    </p>
                  </div>
                  <Switch
                    id="sync-auto-close"
                    checked={autoBackupOnClose}
                    onCheckedChange={setAutoBackupOnClose}
                    disabled={provider === 'none'}
                  />
                </div>

                <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/50">
                  <div>
                    <Label
                      htmlFor="sync-auto-startup"
                      className="cursor-pointer text-xs font-semibold text-slate-800 dark:text-slate-200"
                    >
                      Verificar atualizações na nuvem ao abrir o app
                    </Label>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Exibe um aviso discreto no topo caso outro dispositivo tenha enviado um backup mais recente.
                    </p>
                  </div>
                  <Switch
                    id="sync-auto-startup"
                    checked={autoCheckOnStartup}
                    onCheckedChange={setAutoCheckOnStartup}
                    disabled={provider === 'none'}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                {hasUnsavedChanges ? (
                  <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                    Há alterações não salvas na configuração.
                  </span>
                ) : (
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Configuração aplicada e pronta para sincronizar.
                  </span>
                )}

                <Button
                  type="submit"
                  size="sm"
                  disabled={updateConfigMutation.isPending}
                >
                  {updateConfigMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  {updateConfigMutation.isPending
                    ? 'Salvando...'
                    : 'Salvar configuração'}
                </Button>
              </div>
            </form>
          )}

          {/* Ações Principais de Push / Pull */}
          <div className="flex flex-wrap items-center gap-2.5 border-y border-slate-100 py-4 dark:border-slate-800">
            <Button
              type="button"
              onClick={handlePushNow}
              disabled={!isConfigured || hasUnsavedChanges || isBusy}
              title={
                !isConfigured
                  ? 'Configure um provedor de nuvem antes de enviar'
                  : hasUnsavedChanges
                    ? 'Salve a configuração antes de enviar'
                    : 'Criar snapshot atual e enviar para a nuvem'
              }
            >
              {pushMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CloudUpload className="h-4 w-4" />
              )}
              {pushMutation.isPending
                ? 'Enviando para nuvem...'
                : 'Enviar para Nuvem Agora'}
            </Button>

            <Button
              type="button"
              variant="secondary"
              onClick={handleOpenPullLatest}
              disabled={
                !isConfigured ||
                hasUnsavedChanges ||
                isBusy ||
                (!latestRemote && remoteBackups.length === 0)
              }
              title={
                !isConfigured
                  ? 'Configure um provedor de nuvem primeiro'
                  : !latestRemote && remoteBackups.length === 0
                    ? 'Nenhum backup disponível na nuvem'
                    : 'Importar o backup mais recente encontrado na nuvem'
              }
            >
              {pullMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CloudDownload className="h-4 w-4" />
              )}
              Importar Mais Recente da Nuvem
            </Button>
          </div>

          {/* Lista de Backups na Nuvem */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Backups na Nuvem
                </h4>
                {config?.provider_label && isConfigured && (
                  <span className="text-[11px] text-slate-400 dark:text-slate-500">
                    ({config.provider_label})
                  </span>
                )}
              </div>
              {isConfigured && !remoteLoading && !remoteError && (
                <Badge variant="secondary" className="text-[11px]">
                  {remoteBackups.length}{' '}
                  {remoteBackups.length === 1 ? 'arquivo' : 'arquivos'}
                </Badge>
              )}
            </div>

            {!isConfigured ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 px-6 py-7 text-center dark:border-slate-800">
                <CloudOff className="mb-2 h-7 w-7 text-slate-300 dark:text-slate-600" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Sincronização em nuvem desativada
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                  Selecione um preset acima (Google Drive, OneDrive, Dropbox, Syncthing ou rclone) e salve para listar os backups da nuvem.
                </p>
              </div>
            ) : remoteError ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>
                    {getErrorMessage(
                      remoteErrorObj,
                      'Não foi possível listar os backups na nuvem.',
                    )}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => refetchRemote()}
                >
                  Tentar novamente
                </Button>
              </div>
            ) : remoteLoading ? (
              <div className="space-y-2">
                {Array.from({ length: 2 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70"
                  />
                ))}
              </div>
            ) : remoteBackups.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 px-6 py-7 text-center dark:border-slate-800">
                <HardDrive className="mb-2 h-7 w-7 text-slate-300 dark:text-slate-600" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Nenhum backup encontrado na nuvem ainda
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                  Clique em &ldquo;Enviar para Nuvem Agora&rdquo; para publicar seu primeiro backup sincronizado.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 dark:divide-slate-800 dark:border-slate-800">
                {remoteBackups.map((backup, index) => {
                  const isLatest =
                    latestRemote?.filename === backup.filename || index === 0;
                  return (
                    <div
                      key={backup.filename}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
                          <FileArchive className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="truncate font-mono text-xs font-semibold text-slate-900 dark:text-slate-100"
                              title={backup.filename}
                            >
                              {backup.filename}
                            </span>
                            {isLatest && (
                              <Badge variant="default" className="text-[10px]">
                                Mais recente
                              </Badge>
                            )}
                            {backup.device_name && (
                              <Badge variant="outline" className="gap-1 text-[10px]">
                                <Laptop className="h-2.5 w-2.5" />
                                {backup.device_name}
                              </Badge>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                            <span>{formatDateTimeBR(backup.created_at)}</span>
                            <span>&bull;</span>
                            <span>{formatBytes(backup.size_bytes)}</span>
                            {backup.attachments_count !== null && (
                              <>
                                <span>&bull;</span>
                                <span className="inline-flex items-center gap-1">
                                  <Paperclip className="h-3 w-3" />
                                  {backup.attachments_count}{' '}
                                  {backup.attachments_count === 1
                                    ? 'comprovante'
                                    : 'comprovantes'}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => handleOpenPullSpecific(backup)}
                        disabled={isBusy}
                        title={`Importar ${backup.filename}`}
                      >
                        <CloudDownload className="h-3.5 w-3.5" />
                        Importar
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Dialog de Confirmação de Importação da Nuvem */}
      <Dialog
        open={pullTarget !== null}
        onOpenChange={handleClosePullDialog}
        title="Confirmar importação da nuvem"
        description="Revise atentamente antes de substituir os dados locais pelo backup da nuvem."
        className="max-w-md"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/90 p-3.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="space-y-1.5 leading-relaxed">
              <p className="font-semibold">
                Os dados locais atuais serão substituídos pelo conteúdo deste backup da nuvem.
              </p>
              <p>
                Antes de aplicar a importação, um backup automático de segurança (
                <span className="font-mono font-medium">pre_restore_*.zip</span>
                ) será salvo em <span className="font-mono">data/backups/</span>{' '}
                para que você possa reverter se precisar.
              </p>
            </div>
          </div>

          {pullDialogBackup && (
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-3 dark:border-slate-800 dark:bg-slate-800/40">
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {pullTarget?.mode === 'latest'
                  ? 'Backup mais recente na nuvem'
                  : 'Backup remoto selecionado'}
              </p>
              <p
                className="mt-1 truncate font-mono text-xs font-semibold text-slate-900 dark:text-slate-100"
                title={pullDialogBackup.filename}
              >
                {pullDialogBackup.filename}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {pullDialogBackup.device_name
                  ? `Origem: ${pullDialogBackup.device_name} • `
                  : ''}
                {formatBytes(pullDialogBackup.size_bytes)}
                {pullDialogBackup.created_at
                  ? ` • ${formatDateTimeBR(pullDialogBackup.created_at)}`
                  : ''}
              </p>
            </div>
          )}

          {pullError && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{pullError}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleClosePullDialog(false)}
              disabled={pullMutation.isPending}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmPull}
              disabled={pullMutation.isPending}
            >
              {pullMutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Importando...
                </>
              ) : (
                <>
                  <CloudDownload className="h-4 w-4" />
                  Importar agora
                </>
              )}
            </Button>
          </div>
        </div>
      </Dialog>
    </section>
  );
}
