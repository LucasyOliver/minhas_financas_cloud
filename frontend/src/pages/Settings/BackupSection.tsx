import * as React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  CheckCircle2,
  Database,
  Download,
  FileArchive,
  FolderOpen,
  HardDrive,
  Loader2,
  Paperclip,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

import { backupsApi } from '@/api/backups';
import { useToast } from '@/components/shared/ToastProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import {
  useBackupInfo,
  useCreateLocalBackup,
  useDeleteLocalBackup,
  useLocalBackups,
  useRestoreBackupFromFile,
  useRestoreBackupFromLocal,
} from '@/hooks/useBackups';
import { cn } from '@/lib/utils';
import type { LocalBackupOut, RestoreBackupOut } from '@/types/backups';
import { ApiError } from '@/types/common';

type RestoreTarget =
  | { mode: 'file'; file: File }
  | { mode: 'local'; backup: LocalBackupOut };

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

function formatDateTimeBR(iso: string): string {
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

function triggerFileDownload(url: string, filename?: string): void {
  const link = document.createElement('a');
  link.href = url;
  if (filename) {
    link.download = filename;
  }
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  try {
    triggerFileDownload(objectUrl, filename);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
}

function extractFilenameFromDisposition(
  header: string | null,
  fallback: string,
): string {
  if (!header) return fallback;
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1]);
    } catch {
      return utf8Match[1];
    }
  }
  const simpleMatch = /filename="?([^";]+)"?/i.exec(header);
  return simpleMatch?.[1] || fallback;
}

function buildFallbackBackupFilename(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `minhas_financas_backup_${stamp}.zip`;
}

export function BackupSection() {
  const { toast } = useToast();
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const {
    data: info,
    isLoading: infoLoading,
    isError: infoError,
    error: infoErrorObj,
    refetch: refetchInfo,
  } = useBackupInfo();

  const {
    data: localBackups = [],
    isLoading: backupsLoading,
    isError: backupsError,
    error: backupsErrorObj,
    refetch: refetchBackups,
  } = useLocalBackups();

  const createLocalMutation = useCreateLocalBackup();
  const deleteLocalMutation = useDeleteLocalBackup();
  const restoreFromFileMutation = useRestoreBackupFromFile();
  const restoreFromLocalMutation = useRestoreBackupFromLocal();

  const [restoreTarget, setRestoreTarget] = React.useState<RestoreTarget | null>(null);
  const [restoreError, setRestoreError] = React.useState<string | null>(null);
  const [lastRestoreResult, setLastRestoreResult] =
    React.useState<RestoreBackupOut | null>(null);
  const [confirmDeleteFilename, setConfirmDeleteFilename] = React.useState<
    string | null
  >(null);
  const [isSharing, setIsSharing] = React.useState(false);

  const isRestoring =
    restoreFromFileMutation.isPending || restoreFromLocalMutation.isPending;

  const handleDownloadExport = () => {
    triggerFileDownload(backupsApi.getExportUrl());
    toast.info(
      'Download do backup iniciado',
      'O arquivo .zip com banco de dados e comprovantes está sendo baixado.',
    );
  };

  const handleShareBackup = async () => {
    setIsSharing(true);
    try {
      const response = await fetch(backupsApi.getExportUrl());
      if (!response.ok) {
        throw new Error(`Erro ao gerar backup (HTTP ${response.status}).`);
      }

      const blob = await response.blob();
      const filename = extractFilenameFromDisposition(
        response.headers.get('content-disposition'),
        buildFallbackBackupFilename(),
      );
      const zipFile = new File([blob], filename, { type: 'application/zip' });

      const nav = navigator as Navigator & {
        canShare?: (data?: ShareData) => boolean;
      };
      const supportsFileShare =
        typeof nav.share === 'function' &&
        (typeof nav.canShare !== 'function' || nav.canShare({ files: [zipFile] }));

      if (supportsFileShare) {
        try {
          await nav.share({
            files: [zipFile],
            title: 'Backup Minhas Finanças',
            text: 'Backup completo (.zip) do Minhas Finanças.',
          });
          toast.success(
            'Backup compartilhado',
            `Arquivo "${filename}" enviado para o aplicativo escolhido.`,
          );
          return;
        } catch (shareErr) {
          if (shareErr instanceof DOMException && shareErr.name === 'AbortError') {
            return;
          }
          // Fall through to clean download fallback when share is unsupported/blocked
        }
      }

      triggerBlobDownload(blob, filename);
      toast.info(
        'Backup baixado para compartilhamento',
        'Seu navegador não suporta compartilhamento direto de arquivos. Envie o .zip baixado para o Drive, OneDrive ou outro app.',
        5500,
      );
    } catch (err) {
      toast.error(
        'Erro ao preparar backup para compartilhar',
        getErrorMessage(err, 'Não foi possível gerar o arquivo de backup.'),
      );
    } finally {
      setIsSharing(false);
    }
  };

  const handleCreateLocalBackup = async () => {
    try {
      const created = await createLocalMutation.mutateAsync();
      toast.success(
        'Backup local criado',
        `Snapshot "${created.filename}" (${formatBytes(created.size_bytes)}) salvo com sucesso.`,
      );
    } catch (err) {
      toast.error(
        'Erro ao criar backup local',
        getErrorMessage(err, 'Não foi possível criar o snapshot local.'),
      );
    }
  };

  const handleTriggerFileSelect = () => {
    fileInputRef.current?.click();
  };

  const handleFileSelected = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.zip')) {
      toast.error(
        'Arquivo inválido',
        'Selecione um arquivo de backup válido no formato .zip.',
      );
      return;
    }

    setRestoreError(null);
    setRestoreTarget({ mode: 'file', file });
  };

  const handleOpenRestoreLocal = (backup: LocalBackupOut) => {
    setRestoreError(null);
    setConfirmDeleteFilename(null);
    setRestoreTarget({ mode: 'local', backup });
  };

  const handleCloseRestoreDialog = (open: boolean) => {
    if (!open && !isRestoring) {
      setRestoreTarget(null);
      setRestoreError(null);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreTarget) return;
    setRestoreError(null);

    try {
      const result =
        restoreTarget.mode === 'file'
          ? await restoreFromFileMutation.mutateAsync(restoreTarget.file)
          : await restoreFromLocalMutation.mutateAsync(
              restoreTarget.backup.filename,
            );

      setLastRestoreResult(result);
      setRestoreTarget(null);
      toast.success(
        'Backup restaurado com sucesso',
        `Backup de segurança criado: ${result.safety_backup_filename}. Todos os dados foram atualizados.`,
        6000,
      );
    } catch (err) {
      const message = getErrorMessage(
        err,
        'Não foi possível restaurar o backup selecionado.',
      );
      setRestoreError(message);
      toast.error('Falha na restauração', message, 5000);
    }
  };

  const handleDownloadLocal = (backup: LocalBackupOut) => {
    triggerFileDownload(
      backupsApi.getLocalDownloadUrl(backup.filename),
      backup.filename,
    );
    toast.info('Download iniciado', `Baixando "${backup.filename}".`);
  };

  const handleConfirmDelete = async (filename: string) => {
    try {
      await deleteLocalMutation.mutateAsync(filename);
      setConfirmDeleteFilename(null);
      toast.success('Backup removido', `Arquivo "${filename}" excluído.`);
    } catch (err) {
      toast.error(
        'Erro ao excluir backup',
        getErrorMessage(err, 'Não foi possível excluir o backup local.'),
      );
    }
  };

  const targetFilename =
    restoreTarget?.mode === 'file'
      ? restoreTarget.file.name
      : restoreTarget?.backup.filename ?? '';

  const targetSize =
    restoreTarget?.mode === 'file'
      ? restoreTarget.file.size
      : restoreTarget?.backup.size_bytes ?? 0;

  return (
    <>
      <Card>
        <CardHeader className="flex-wrap">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
              <HardDrive className="h-4 w-4" />
            </div>
            <div>
              <CardTitle>Backup e Restauração</CardTitle>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Exporte cópias completas do banco de dados e comprovantes ou restaure snapshots locais com segurança.
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => {
              void refetchInfo();
              void refetchBackups();
            }}
            title="Atualizar informações de backup"
            aria-label="Atualizar informações de backup"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </CardHeader>

        <CardContent className="space-y-5">
          {/* Banner de restauração bem-sucedida */}
          {lastRestoreResult && (
            <div className="flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div className="space-y-0.5 text-xs">
                  <p className="font-semibold text-emerald-900 dark:text-emerald-100">
                    Restauração concluída em {formatDateTimeBR(lastRestoreResult.restored_at)}
                  </p>
                  <p>
                    Backup de segurança preservado:{' '}
                    <span className="font-mono font-medium">
                      {lastRestoreResult.safety_backup_filename}
                    </span>{' '}
                    ({lastRestoreResult.restored_attachments_count}{' '}
                    {lastRestoreResult.restored_attachments_count === 1
                      ? 'comprovante restaurado'
                      : 'comprovantes restaurados'}
                    ).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLastRestoreResult(null)}
                aria-label="Fechar aviso"
                className="rounded p-1 text-emerald-700 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/50 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Resumo de Armazenamento Local */}
          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Armazenamento Local
            </h4>

            {infoError ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>
                    {getErrorMessage(
                      infoErrorObj,
                      'Não foi possível carregar informações de armazenamento.',
                    )}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => refetchInfo()}
                >
                  Tentar novamente
                </Button>
              </div>
            ) : infoLoading ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-20 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70"
                  />
                ))}
              </div>
            ) : info ? (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="flex items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-600 dark:bg-blue-950/70 dark:text-blue-400">
                      <Database className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Banco de Dados
                      </p>
                      <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        {formatBytes(info.database_size_bytes)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-600 dark:bg-emerald-950/70 dark:text-emerald-400">
                      <Paperclip className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Comprovantes Anexados
                      </p>
                      <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        {info.attachments_count}{' '}
                        <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                          {info.attachments_count === 1 ? 'arquivo' : 'arquivos'}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-600 dark:bg-amber-950/70 dark:text-amber-400">
                      <Archive className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Backups Locais
                      </p>
                      <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        {info.backups_count}{' '}
                        <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                          {info.backups_count === 1 ? 'snapshot' : 'snapshots'}
                        </span>
                      </p>
                    </div>
                  </div>
                </div>

                {/* Caminhos locais em monospace discreto */}
                <div className="rounded-xl border border-slate-200/70 bg-slate-50/50 px-3.5 py-2.5 dark:border-slate-800/80 dark:bg-slate-900/40">
                  <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>Caminhos locais</span>
                  </div>
                  <dl className="space-y-1 text-[11px]">
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-2">
                      <dt className="shrink-0 font-medium text-slate-500 dark:text-slate-400">
                        Banco:
                      </dt>
                      <dd
                        className="truncate font-mono text-slate-600 dark:text-slate-300"
                        title={info.database_path}
                      >
                        {info.database_path}
                      </dd>
                    </div>
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-2">
                      <dt className="shrink-0 font-medium text-slate-500 dark:text-slate-400">
                        Comprovantes:
                      </dt>
                      <dd
                        className="truncate font-mono text-slate-600 dark:text-slate-300"
                        title={info.attachments_dir}
                      >
                        {info.attachments_dir}
                      </dd>
                    </div>
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-2">
                      <dt className="shrink-0 font-medium text-slate-500 dark:text-slate-400">
                        Backups:
                      </dt>
                      <dd
                        className="truncate font-mono text-slate-600 dark:text-slate-300"
                        title={info.backups_dir}
                      >
                        {info.backups_dir}
                      </dd>
                    </div>
                  </dl>
                </div>
              </>
            ) : null}
          </div>

          {/* Ações Principais */}
          <div className="flex flex-wrap items-center gap-2.5 border-y border-slate-100 py-4 dark:border-slate-800">
            <Button
              type="button"
              onClick={handleDownloadExport}
              disabled={isRestoring || isSharing}
            >
              <Download className="h-4 w-4" />
              Baixar Backup (.zip)
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={handleShareBackup}
              disabled={isRestoring || isSharing}
              title="Compartilhar o arquivo .zip diretamente para Google Drive, OneDrive, WhatsApp ou outros apps"
            >
              {isSharing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Share2 className="h-4 w-4" />
              )}
              {isSharing
                ? 'Preparando...'
                : 'Compartilhar (Drive / OneDrive / Apps)'}
            </Button>

            <Button
              type="button"
              variant="secondary"
              onClick={handleCreateLocalBackup}
              disabled={createLocalMutation.isPending || isRestoring || isSharing}
            >
              {createLocalMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Archive className="h-4 w-4" />
              )}
              {createLocalMutation.isPending
                ? 'Criando backup...'
                : 'Criar Backup Local Agora'}
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={handleTriggerFileSelect}
              disabled={isRestoring}
            >
              <Upload className="h-4 w-4" />
              Restaurar de arquivo (.zip)
            </Button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              onChange={handleFileSelected}
            />
          </div>

          {/* Lista de Backups Locais */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Backups Locais
                </h4>
                <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                  data/backups/
                </span>
              </div>
              {!backupsLoading && !backupsError && (
                <Badge variant="secondary" className="text-[11px]">
                  {localBackups.length}{' '}
                  {localBackups.length === 1 ? 'arquivo' : 'arquivos'}
                </Badge>
              )}
            </div>

            {backupsError ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>
                    {getErrorMessage(
                      backupsErrorObj,
                      'Não foi possível listar os backups locais.',
                    )}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => refetchBackups()}
                >
                  Tentar novamente
                </Button>
              </div>
            ) : backupsLoading ? (
              <div className="space-y-2">
                {Array.from({ length: 2 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70"
                  />
                ))}
              </div>
            ) : localBackups.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 px-6 py-8 text-center dark:border-slate-800">
                <FileArchive className="mb-2 h-7 w-7 text-slate-300 dark:text-slate-600" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Nenhum backup local encontrado
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                  Clique em &ldquo;Criar Backup Local Agora&rdquo; para salvar um snapshot rápido na pasta local do aplicativo.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 dark:divide-slate-800 dark:border-slate-800">
                {localBackups.map((backup) => {
                  const isConfirmingDelete =
                    confirmDeleteFilename === backup.filename;
                  const isDeletingThis =
                    deleteLocalMutation.isPending &&
                    deleteLocalMutation.variables === backup.filename;

                  return (
                    <div
                      key={backup.filename}
                      className={cn(
                        'flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40',
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div
                          className={cn(
                            'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
                            backup.is_safety_backup
                              ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-400'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
                          )}
                        >
                          {backup.is_safety_backup ? (
                            <ShieldCheck className="h-4 w-4" />
                          ) : (
                            <FileArchive className="h-4 w-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="truncate font-mono text-xs font-semibold text-slate-900 dark:text-slate-100"
                              title={backup.filename}
                            >
                              {backup.filename}
                            </span>
                            {backup.is_safety_backup && (
                              <Badge variant="warning" className="text-[10px]">
                                Segurança
                              </Badge>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {formatDateTimeBR(backup.created_at)} &bull;{' '}
                            {formatBytes(backup.size_bytes)}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {isConfirmingDelete ? (
                          <div className="flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50/80 px-2 py-1 dark:border-red-900/60 dark:bg-red-950/40">
                            <span className="text-xs font-medium text-red-700 dark:text-red-300">
                              Excluir backup?
                            </span>
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              className="h-7 px-2.5 text-xs"
                              onClick={() => handleConfirmDelete(backup.filename)}
                              disabled={isDeletingThis}
                            >
                              {isDeletingThis ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : null}
                              Confirmar
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-xs"
                              onClick={() => setConfirmDeleteFilename(null)}
                              disabled={isDeletingThis}
                            >
                              Cancelar
                            </Button>
                          </div>
                        ) : (
                          <>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => handleDownloadLocal(backup)}
                              disabled={isRestoring}
                              title="Baixar este backup"
                            >
                              <Download className="h-3.5 w-3.5" />
                              Baixar
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => handleOpenRestoreLocal(backup)}
                              disabled={isRestoring}
                              title="Restaurar dados a partir deste backup"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              Restaurar
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() =>
                                setConfirmDeleteFilename(backup.filename)
                              }
                              disabled={isRestoring || isDeletingThis}
                              title="Excluir backup local"
                              aria-label={`Excluir ${backup.filename}`}
                              className="text-slate-500 hover:bg-red-50 hover:text-red-600 dark:text-slate-400 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Dialog de Confirmação de Restauração */}
      <Dialog
        open={restoreTarget !== null}
        onOpenChange={handleCloseRestoreDialog}
        title="Confirmar restauração de backup"
        description="Revise atentamente antes de substituir os dados atuais do aplicativo."
        className="max-w-md"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/90 p-3.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="space-y-1.5 leading-relaxed">
              <p className="font-semibold">
                Os dados atuais serão substituídos pelo conteúdo deste backup.
              </p>
              <p>
                Para sua segurança, um backup automático de proteção (
                <span className="font-mono font-medium">pre_restore_...zip</span>
                ) será criado em{' '}
                <span className="font-mono">data/backups/</span> antes da
                restauração, permitindo reverter caso necessário.
              </p>
            </div>
          </div>

          {restoreTarget && (
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-3 dark:border-slate-800 dark:bg-slate-800/40">
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {restoreTarget.mode === 'file'
                  ? 'Arquivo selecionado'
                  : 'Backup local selecionado'}
              </p>
              <p
                className="mt-1 truncate font-mono text-xs font-semibold text-slate-900 dark:text-slate-100"
                title={targetFilename}
              >
                {targetFilename}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Tamanho: {formatBytes(targetSize)}
                {restoreTarget.mode === 'local'
                  ? ` • Criado em ${formatDateTimeBR(restoreTarget.backup.created_at)}`
                  : ''}
              </p>
            </div>
          )}

          {restoreError && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{restoreError}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleCloseRestoreDialog(false)}
              disabled={isRestoring}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmRestore}
              disabled={isRestoring}
            >
              {isRestoring ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Restaurando...
                </>
              ) : (
                <>
                  <RotateCcw className="h-4 w-4" />
                  Restaurar agora
                </>
              )}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
