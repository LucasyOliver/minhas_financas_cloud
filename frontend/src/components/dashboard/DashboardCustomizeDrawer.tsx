import * as React from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  GripVertical,
  LayoutGrid,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';

import { useToast } from '@/components/shared/ToastProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label, Switch } from '@/components/ui/form-controls';
import { useProfiles, useUpdateProfilePreferences } from '@/hooks/useProfiles';
import {
  DASHBOARD_WIDGET_META,
  type DashboardLayoutConfig,
  type DashboardWidgetId,
  DEFAULT_DASHBOARD_LAYOUT,
  type OverviewKpisMode,
  serializeDashboardLayout,
  WIDGET_SPAN_LABELS,
  type WidgetSpan,
} from '@/lib/dashboardWidgets';
import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';
import { ApiError } from '@/types/common';

interface DashboardCustomizeDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  layout: DashboardLayoutConfig;
}

const KPI_MODE_OPTIONS: Array<{ value: OverviewKpisMode; label: string }> = [
  { value: '6', label: '6 indicadores' },
  { value: '4', label: '4 indicadores' },
];

const SPAN_OPTIONS: WidgetSpan[] = ['narrow', 'wide', 'full'];

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function cloneLayout(layout: DashboardLayoutConfig): DashboardLayoutConfig {
  return {
    widgets: layout.widgets.map((w) => ({ ...w })),
    overview_kpis_mode: layout.overview_kpis_mode,
  };
}

export function DashboardCustomizeDrawer({
  open,
  onOpenChange,
  layout,
}: DashboardCustomizeDrawerProps) {
  const { activeProfileId } = useAppState();
  const { data: profiles = [] } = useProfiles(false);
  const updatePrefsMutation = useUpdateProfilePreferences();
  const { toast } = useToast();

  const resolvedProfileId = React.useMemo(() => {
    if (activeProfileId !== null) return activeProfileId;
    const fallback = profiles.find((p) => p.is_default) ?? profiles[0];
    return fallback?.id ?? null;
  }, [activeProfileId, profiles]);

  const [draftLayout, setDraftLayout] = React.useState<DashboardLayoutConfig>(
    () => cloneLayout(layout),
  );
  const draftLayoutRef = React.useRef<DashboardLayoutConfig>(draftLayout);
  draftLayoutRef.current = draftLayout;

  const [searchQuery, setSearchQuery] = React.useState('');
  const [draggedId, setDraggedId] = React.useState<DashboardWidgetId | null>(
    null,
  );
  const [dragOverId, setDragOverId] = React.useState<DashboardWidgetId | null>(
    null,
  );
  const [inFlightCount, setInFlightCount] = React.useState(0);
  const [justSaved, setJustSaved] = React.useState(false);
  const latestRequestIdRef = React.useRef(0);

  // Sincroniza rascunho com servidor quando não há mutação em andamento
  React.useEffect(() => {
    if (inFlightCount === 0) {
      const cloned = cloneLayout(layout);
      draftLayoutRef.current = cloned;
      setDraftLayout(cloned);
    }
  }, [layout, inFlightCount]);

  // Limpa busca e feedback transitório ao abrir
  React.useEffect(() => {
    if (open) {
      setSearchQuery('');
      setJustSaved(false);
      setDraggedId(null);
      setDragOverId(null);
    }
  }, [open]);

  // Fechar com Escape
  React.useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onOpenChange]);

  const persistLayout = React.useCallback(
    async (
      nextLayout: DashboardLayoutConfig,
      serializedPayload: Record<string, unknown> | null,
      rollbackLayout: DashboardLayoutConfig,
      successNotice?: string,
    ) => {
      if (resolvedProfileId === null) {
        draftLayoutRef.current = rollbackLayout;
        setDraftLayout(rollbackLayout);
        toast.error(
          'Perfil não encontrado',
          'Selecione um perfil ativo antes de personalizar o resumo.',
        );
        return;
      }

      const requestId = ++latestRequestIdRef.current;
      draftLayoutRef.current = nextLayout;
      setDraftLayout(nextLayout);
      setInFlightCount((c) => c + 1);
      setJustSaved(false);

      try {
        await updatePrefsMutation.mutateAsync({
          id: resolvedProfileId,
          payload: { dashboard_layout: serializedPayload },
        });
        if (latestRequestIdRef.current === requestId) {
          setJustSaved(true);
        }
        if (successNotice) {
          toast.info(successNotice);
        }
      } catch (err) {
        if (latestRequestIdRef.current === requestId) {
          draftLayoutRef.current = rollbackLayout;
          setDraftLayout(rollbackLayout);
        }
        const message =
          err instanceof ApiError
            ? err.message
            : 'Não foi possível salvar o layout do resumo. Tente novamente.';
        toast.error('Erro ao salvar resumo', message);
      } finally {
        setInFlightCount((c) => Math.max(0, c - 1));
      }
    },
    [resolvedProfileId, toast, updatePrefsMutation],
  );

  const applyUpdate = React.useCallback(
    (updater: (current: DashboardLayoutConfig) => DashboardLayoutConfig) => {
      const previous = cloneLayout(draftLayoutRef.current);
      const next = updater(cloneLayout(draftLayoutRef.current));
      void persistLayout(next, serializeDashboardLayout(next), previous);
    },
    [persistLayout],
  );

  const handleChangeKpisMode = (nextMode: OverviewKpisMode) => {
    if (draftLayoutRef.current.overview_kpis_mode === nextMode) return;
    applyUpdate((current) => ({
      ...current,
      overview_kpis_mode: nextMode,
    }));
  };

  const handleToggleWidget = (id: DashboardWidgetId, enabled: boolean) => {
    applyUpdate((current) => ({
      ...current,
      widgets: current.widgets.map((w) =>
        w.id === id ? { ...w, enabled } : w,
      ),
    }));
  };

  const handleChangeSpan = (id: DashboardWidgetId, span: WidgetSpan) => {
    const existing = draftLayoutRef.current.widgets.find((w) => w.id === id);
    if (!existing || existing.span === span) return;
    applyUpdate((current) => ({
      ...current,
      widgets: current.widgets.map((w) => (w.id === id ? { ...w, span } : w)),
    }));
  };

  const handleMoveWidget = (id: DashboardWidgetId, direction: -1 | 1) => {
    const idx = draftLayoutRef.current.widgets.findIndex((w) => w.id === id);
    if (idx === -1) return;
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= draftLayoutRef.current.widgets.length) {
      return;
    }

    applyUpdate((current) => {
      const nextWidgets = [...current.widgets];
      const [moved] = nextWidgets.splice(idx, 1);
      nextWidgets.splice(targetIdx, 0, moved);
      return { ...current, widgets: nextWidgets };
    });
  };

  const handleReorderById = (
    sourceId: DashboardWidgetId,
    targetId: DashboardWidgetId,
  ) => {
    if (sourceId === targetId) return;
    const sourceIdx = draftLayoutRef.current.widgets.findIndex(
      (w) => w.id === sourceId,
    );
    const targetIdx = draftLayoutRef.current.widgets.findIndex(
      (w) => w.id === targetId,
    );
    if (sourceIdx === -1 || targetIdx === -1) return;

    applyUpdate((current) => {
      const nextWidgets = [...current.widgets];
      const [moved] = nextWidgets.splice(sourceIdx, 1);
      nextWidgets.splice(targetIdx, 0, moved);
      return { ...current, widgets: nextWidgets };
    });
  };

  const handleRestoreDefaults = () => {
    const previous = cloneLayout(draftLayoutRef.current);
    const next = cloneLayout(DEFAULT_DASHBOARD_LAYOUT);
    void persistLayout(
      next,
      null,
      previous,
      'Resumo restaurado para o layout padrão.',
    );
  };

  const normalizedQuery = normalizeSearch(searchQuery);
  const isFiltering = normalizedQuery.length > 0;

  const filteredWidgets = React.useMemo(() => {
    if (!isFiltering) return draftLayout.widgets;
    const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
    return draftLayout.widgets.filter((widget) => {
      const meta = DASHBOARD_WIDGET_META[widget.id];
      const haystack = normalizeSearch(
        `${meta.title} ${meta.description} ${meta.category}`,
      );
      return tokens.every((token) => haystack.includes(token));
    });
  }, [draftLayout.widgets, isFiltering, normalizedQuery]);

  if (!open) return null;

  const isSaving = inFlightCount > 0;
  const enabledCount = draftLayout.widgets.filter((w) => w.enabled).length;
  const totalCount = draftLayout.widgets.length;

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[1px] transition-opacity"
        onMouseDown={() => onOpenChange(false)}
        aria-hidden="true"
      />

      {/* Right Slide-over Drawer */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="dashboard-customize-drawer-title"
        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[480px] flex-col border-l border-slate-200 bg-[var(--surface-card)] shadow-2xl dark:border-slate-800"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-hairline)] px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/70 dark:text-blue-400">
                <LayoutGrid className="h-4 w-4" />
              </span>
              <h2
                id="dashboard-customize-drawer-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                Configurar resumo
              </h2>
            </div>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Escolha quais blocos exibir, reordene arrastando ou pelas setas e
              ajuste a largura no Dashboard.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
            aria-label="Fechar configuração do resumo"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Busca rápida */}
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Buscar bloco por nome ou descrição..."
              aria-label="Buscar bloco do Dashboard"
              className="flex h-9 w-full rounded-xl border border-slate-200 bg-white pr-8 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            {isFiltering && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Limpar busca"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Controle segmentado: Visão geral (KPIs) 6 vs 4 */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)]/50 p-3.5">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Visão geral (KPIs)
                </Label>
                <span className="text-[11px] text-[var(--text-secondary)]">
                  Modo dos cartões
                </span>
              </div>
              <div
                role="radiogroup"
                aria-label="Visão geral (KPIs)"
                className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-700/80 dark:bg-slate-800/70"
              >
                {KPI_MODE_OPTIONS.map((opt) => {
                  const active = draftLayout.overview_kpis_mode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => handleChangeKpisMode(opt.value)}
                      className={cn(
                        'rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all cursor-pointer',
                        active
                          ? 'bg-white text-blue-700 shadow-2xs ring-1 ring-slate-200/80 dark:bg-slate-900 dark:text-blue-400 dark:ring-slate-700'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200',
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Lista de blocos reordenáveis */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between px-0.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Blocos do Dashboard
              </h3>
              <span className="text-[11px] font-medium text-[var(--text-secondary)] tabular-nums">
                {enabledCount} de {totalCount} ativos
              </span>
            </div>

            {filteredWidgets.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-hairline)] px-4 py-8 text-center">
                <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                  Nenhum bloco encontrado
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Tente outro termo ou limpe a busca para visualizar todos os
                  blocos.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {filteredWidgets.map((widget) => {
                  const meta = DASHBOARD_WIDGET_META[widget.id];
                  const Icon = meta.icon;
                  const fullIndex = draftLayout.widgets.findIndex(
                    (w) => w.id === widget.id,
                  );
                  const isFirst = fullIndex <= 0;
                  const isLast = fullIndex === draftLayout.widgets.length - 1;
                  const isDragging = draggedId === widget.id;
                  const isDragOver =
                    dragOverId === widget.id && draggedId !== widget.id;

                  return (
                    <div
                      key={widget.id}
                      draggable={!isFiltering}
                      onDragStart={(event) => {
                        if (isFiltering) return;
                        setDraggedId(widget.id);
                        event.dataTransfer.effectAllowed = 'move';
                        event.dataTransfer.setData('text/plain', widget.id);
                      }}
                      onDragOver={(event) => {
                        if (isFiltering || !draggedId) return;
                        event.preventDefault();
                        event.dataTransfer.dropEffect = 'move';
                        if (dragOverId !== widget.id) {
                          setDragOverId(widget.id);
                        }
                      }}
                      onDragLeave={() => {
                        if (dragOverId === widget.id) {
                          setDragOverId(null);
                        }
                      }}
                      onDrop={(event) => {
                        if (isFiltering) return;
                        event.preventDefault();
                        const sourceId =
                          draggedId ??
                          (event.dataTransfer.getData(
                            'text/plain',
                          ) as DashboardWidgetId);
                        if (sourceId && sourceId !== widget.id) {
                          handleReorderById(sourceId, widget.id);
                        }
                        setDraggedId(null);
                        setDragOverId(null);
                      }}
                      onDragEnd={() => {
                        setDraggedId(null);
                        setDragOverId(null);
                      }}
                      className={cn(
                        'rounded-xl border p-3 transition-all',
                        widget.enabled
                          ? 'border-[var(--border-hairline)] bg-[var(--surface-card)]'
                          : 'border-[var(--border-hairline)] bg-[var(--surface-subcard)]/45 opacity-80',
                        isDragging && 'scale-[0.99] opacity-55',
                        isDragOver &&
                          'border-blue-500 bg-blue-50/40 ring-1 ring-blue-500/30 dark:border-blue-400 dark:bg-blue-950/30',
                      )}
                    >
                      {/* Linha superior: drag + ícone + título + controles de ordem + switch */}
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex min-w-0 items-start gap-2.5">
                          <span
                            title={
                              isFiltering
                                ? 'Limpe a busca para arrastar'
                                : 'Arraste para reordenar'
                            }
                            className={cn(
                              'mt-1 shrink-0 text-slate-400 dark:text-slate-500',
                              isFiltering
                                ? 'cursor-not-allowed opacity-40'
                                : 'cursor-grab active:cursor-grabbing hover:text-slate-600 dark:hover:text-slate-300',
                            )}
                          >
                            <GripVertical className="h-4 w-4" />
                          </span>

                          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            <Icon className="h-3.5 w-3.5" />
                          </span>

                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Label
                                htmlFor={`widget-switch-${widget.id}`}
                                className="cursor-pointer text-sm font-medium text-slate-800 dark:text-slate-100"
                              >
                                {meta.title}
                              </Label>
                              {widget.id === 'ai_assistant_preview' && (
                                <Badge
                                  variant="secondary"
                                  className="px-1.5 py-0 text-[10px]"
                                >
                                  Fase 2
                                </Badge>
                              )}
                            </div>
                            <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-secondary)]">
                              {meta.description}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleMoveWidget(widget.id, -1)}
                            disabled={isFiltering || isFirst}
                            aria-label={`Mover ${meta.title} para cima`}
                            title="Mover para cima"
                            className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:pointer-events-none disabled:opacity-35 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
                          >
                            <ChevronUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveWidget(widget.id, 1)}
                            disabled={isFiltering || isLast}
                            aria-label={`Mover ${meta.title} para baixo`}
                            title="Mover para baixo"
                            className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:pointer-events-none disabled:opacity-35 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
                          >
                            <ChevronDown className="h-3.5 w-3.5" />
                          </button>
                          <div className="pl-1">
                            <Switch
                              id={`widget-switch-${widget.id}`}
                              checked={widget.enabled}
                              onCheckedChange={(checked) =>
                                handleToggleWidget(widget.id, checked)
                              }
                            />
                          </div>
                        </div>
                      </div>

                      {/* Linha inferior: seletor compacto de largura */}
                      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2">
                        <span className="text-[11px] text-[var(--text-secondary)]">
                          Largura no desktop
                        </span>
                        <div
                          role="radiogroup"
                          aria-label={`Largura de ${meta.title}`}
                          className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-700/80 dark:bg-slate-800/70"
                        >
                          {SPAN_OPTIONS.map((spanOption) => {
                            const active = widget.span === spanOption;
                            return (
                              <button
                                key={spanOption}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                onClick={() =>
                                  handleChangeSpan(widget.id, spanOption)
                                }
                                className={cn(
                                  'rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer',
                                  active
                                    ? 'bg-white text-blue-700 shadow-2xs ring-1 ring-slate-200/80 dark:bg-slate-900 dark:text-blue-400 dark:ring-slate-700'
                                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200',
                                )}
                              >
                                {WIDGET_SPAN_LABELS[spanOption]}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-[var(--border-hairline)] bg-slate-50/70 px-6 py-3.5 dark:bg-slate-900/80">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleRestoreDefaults}
              disabled={isSaving}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restaurar padrão
            </Button>

            {isSaving ? (
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                Salvando...
              </span>
            ) : justSaved ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                <Check className="h-3 w-3" />
                Salvo
              </span>
            ) : null}
          </div>

          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            Concluir
          </Button>
        </div>
      </aside>
    </>
  );
}
