import * as React from 'react';
import {
  Check,
  LineChart as LineChartIcon,
  PiggyBank,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  X,
} from 'lucide-react';

import { useToast } from '@/components/shared/ToastProvider';
import { Button } from '@/components/ui/button';
import { Label, Switch } from '@/components/ui/form-controls';
import { useProfiles, useUpdateProfilePreferences } from '@/hooks/useProfiles';
import { cn } from '@/lib/utils';
import { useAppState } from '@/stores/appStore';
import { ApiError } from '@/types/common';
import {
  DEFAULT_BALANCE_CONFIG,
  type BalanceConfigOut,
  type BalanceConfigPatchIn,
  type BudgetForecastMode,
  type HeroSecondaryMode,
  type ProfilePreferencesPatchIn,
  type SparklineDateReference,
  type SparklinePeriod,
  type SparklineXAxis,
} from '@/types/profiles';

interface BalanceConfigDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  balanceConfig: BalanceConfigOut;
}

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

function SegmentedPill<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: {
  label: string;
  value: T;
  options: Array<SegmentedOption<T>>;
  onChange: (next: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium text-slate-700 dark:text-slate-300">
        {label}
      </Label>
      <div
        role="radiogroup"
        aria-label={label}
        className={cn(
          'grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-700/80 dark:bg-slate-800/70',
          disabled && 'opacity-50',
        )}
      >
        {options.map((opt) => {
          const active = value === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled}
              onClick={() => onChange(opt.value)}
              className={cn(
                'rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all cursor-pointer disabled:cursor-not-allowed',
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
  );
}

function ToggleRow({
  id,
  label,
  description,
  checked,
  onCheckedChange,
  disabled = false,
}: {
  id: string;
  label: string;
  description?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex items-start justify-between gap-4 py-2.5',
        disabled && 'opacity-50',
      )}
    >
      <div className="min-w-0">
        <Label
          htmlFor={id}
          className={cn(
            'text-sm font-medium text-slate-800 dark:text-slate-200',
            !disabled && 'cursor-pointer',
          )}
        >
          {label}
        </Label>
        {description && (
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-secondary)]">
            {description}
          </p>
        )}
      </div>
      <div className="pt-0.5">
        <Switch
          id={id}
          checked={checked}
          onCheckedChange={onCheckedChange}
          disabled={disabled}
        />
      </div>
    </div>
  );
}

const HERO_SECONDARY_OPTIONS: Array<SegmentedOption<HeroSecondaryMode>> = [
  { value: 'opening_projected', label: 'Saldo inicial e previsto' },
  { value: 'income_expense', label: 'Entradas e Saídas' },
];

const SPARKLINE_PERIOD_OPTIONS: Array<SegmentedOption<SparklinePeriod>> = [
  { value: 'last_7_days', label: 'Últimos 7 dias' },
  { value: 'current_week', label: 'Semana atual' },
];

const SPARKLINE_X_AXIS_OPTIONS: Array<SegmentedOption<SparklineXAxis>> = [
  { value: 'month_days', label: 'Dias do mês' },
  { value: 'weekdays', label: 'Dias da semana' },
];

const SPARKLINE_DATE_REF_OPTIONS: Array<
  SegmentedOption<SparklineDateReference>
> = [
  { value: 'transaction', label: 'Lançamento' },
  { value: 'due', label: 'Vencimento' },
];

const BUDGET_MODE_CARDS: Array<{
  value: BudgetForecastMode;
  title: string;
  description: string;
}> = [
  {
    value: 'remaining_only',
    title: 'Deduzir apenas saldo disponível',
    description:
      'Soma ou deduz apenas o valor restante ainda não realizado em cada orçamento marcado.',
  },
  {
    value: 'total_marked',
    title: 'Deduzir valor total marcado',
    description:
      'Considera integralmente o teto configurado dos orçamentos marcados para previsão.',
  },
];

export function BalanceConfigDrawer({
  open,
  onOpenChange,
  balanceConfig,
}: BalanceConfigDrawerProps) {
  const {
    activeProfileId,
    showPercentagesInPrivacy,
    setShowPercentagesInPrivacy,
  } = useAppState();
  const { data: profiles = [] } = useProfiles(false);
  const updatePrefsMutation = useUpdateProfilePreferences();
  const { toast } = useToast();

  const resolvedProfileId = React.useMemo(() => {
    if (activeProfileId !== null) return activeProfileId;
    const fallback = profiles.find((p) => p.is_default) ?? profiles[0];
    return fallback?.id ?? null;
  }, [activeProfileId, profiles]);

  const [draftConfig, setDraftConfig] =
    React.useState<BalanceConfigOut>(balanceConfig);
  const [inFlightCount, setInFlightCount] = React.useState(0);
  const [justSaved, setJustSaved] = React.useState(false);

  // Sync draft with server config whenever no local mutation is in flight
  React.useEffect(() => {
    if (inFlightCount === 0) {
      setDraftConfig(balanceConfig);
    }
  }, [balanceConfig, inFlightCount]);

  // Reset transient saved indicator when opening
  React.useEffect(() => {
    if (open) {
      setJustSaved(false);
    }
  }, [open]);

  // Close on Escape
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

  const persistPatch = React.useCallback(
    async (
      payload: ProfilePreferencesPatchIn,
      onRollback: () => void,
      successNotice?: string,
    ) => {
      if (resolvedProfileId === null) {
        onRollback();
        toast.error(
          'Perfil não encontrado',
          'Selecione um perfil ativo antes de alterar preferências.',
        );
        return;
      }

      setInFlightCount((c) => c + 1);
      setJustSaved(false);
      try {
        await updatePrefsMutation.mutateAsync({
          id: resolvedProfileId,
          payload,
        });
        setJustSaved(true);
        if (successNotice) {
          toast.info(successNotice);
        }
      } catch (err) {
        onRollback();
        const message =
          err instanceof ApiError
            ? err.message
            : 'Não foi possível salvar a preferência. Tente novamente.';
        toast.error('Erro ao salvar configuração', message);
      } finally {
        setInFlightCount((c) => Math.max(0, c - 1));
      }
    },
    [resolvedProfileId, toast, updatePrefsMutation],
  );

  const updateBalanceField = <K extends keyof BalanceConfigOut>(
    key: K,
    value: BalanceConfigOut[K],
  ) => {
    const previousValue = draftConfig[key];
    if (previousValue === value) return;

    setDraftConfig((prev) => ({ ...prev, [key]: value }));

    const patch: BalanceConfigPatchIn = { [key]: value };
    void persistPatch({ balance_config: patch }, () => {
      setDraftConfig((prev) => ({ ...prev, [key]: previousValue }));
    });
  };

  const handleTogglePercentagesInPrivacy = (nextValue: boolean) => {
    const previousValue = showPercentagesInPrivacy;
    if (previousValue === nextValue) return;

    setShowPercentagesInPrivacy(nextValue);

    void persistPatch({ show_percentages_in_privacy: nextValue }, () => {
      setShowPercentagesInPrivacy(previousValue);
    });
  };

  const handleRestoreDefaults = () => {
    const previousConfig = draftConfig;
    const previousShowPct = showPercentagesInPrivacy;

    setDraftConfig(DEFAULT_BALANCE_CONFIG);
    setShowPercentagesInPrivacy(true);

    void persistPatch(
      {
        balance_config: DEFAULT_BALANCE_CONFIG,
        show_percentages_in_privacy: true,
      },
      () => {
        setDraftConfig(previousConfig);
        setShowPercentagesInPrivacy(previousShowPct);
      },
      'Configurações de saldo e gráfico restauradas para o padrão.',
    );
  };

  if (!open) return null;

  const isSaving = inFlightCount > 0;
  const sparklineSubDisabled = !draftConfig.sparkline_enabled;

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
        aria-labelledby="balance-config-drawer-title"
        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[480px] flex-col border-l border-slate-200 bg-[var(--surface-card)] shadow-2xl dark:border-slate-800"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-hairline)] px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/70 dark:text-blue-400">
                <SlidersHorizontal className="h-4 w-4" />
              </span>
              <h2
                id="balance-config-drawer-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                Configurar saldo e gráfico
              </h2>
            </div>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Alterações são salvas automaticamente neste perfil e aplicadas ao
              Dashboard.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
            aria-label="Fechar configurações"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* Seção 1: Saldo & Privacidade */}
          <section aria-label="Saldo e privacidade" className="space-y-3">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Saldo &amp; Privacidade
              </h3>
            </div>

            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)]/40 px-4 py-1.5">
              <div className="divide-y divide-[var(--border-hairline)]">
                <ToggleRow
                  id="cfg-include-opening-balance"
                  label="Considerar saldo inicial"
                  description="Inclui o saldo acumulado dos meses anteriores no saldo atual e previsto."
                  checked={draftConfig.include_opening_balance}
                  onCheckedChange={(val) =>
                    updateBalanceField('include_opening_balance', val)
                  }
                />

                <ToggleRow
                  id="cfg-accumulate-future-balance"
                  label="Acumular saldo na navegação futura"
                  description="Propaga o saldo previsto ao avançar para os próximos meses."
                  checked={draftConfig.accumulate_future_balance}
                  onCheckedChange={(val) =>
                    updateBalanceField('accumulate_future_balance', val)
                  }
                />

                <div className="py-3">
                  <SegmentedPill
                    label="Exibir com o saldo"
                    value={draftConfig.hero_secondary_mode}
                    options={HERO_SECONDARY_OPTIONS}
                    onChange={(val) =>
                      updateBalanceField('hero_secondary_mode', val)
                    }
                  />
                </div>

                <ToggleRow
                  id="cfg-show-percentages-privacy"
                  label="Exibir porcentagens no modo privado"
                  description="Mantém percentuais visíveis em gráficos e comparativos enquanto valores monetários estiverem ocultos."
                  checked={showPercentagesInPrivacy}
                  onCheckedChange={handleTogglePercentagesInPrivacy}
                />
              </div>
            </div>
          </section>

          {/* Seção 2: Orçamentos no Saldo Previsto */}
          <section
            aria-label="Orçamentos no saldo previsto"
            className="space-y-3"
          >
            <div className="flex items-center gap-2">
              <PiggyBank className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Orçamentos no Saldo Previsto
              </h3>
            </div>

            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)]/40 px-4 py-1.5">
              <div className="divide-y divide-[var(--border-hairline)]">
                <ToggleRow
                  id="cfg-income-budgets-forecast"
                  label="Orçamentos de receitas no saldo previsto"
                  description="Considera metas de receita marcadas para projeção no saldo previsto."
                  checked={draftConfig.include_income_budgets_in_forecast}
                  onCheckedChange={(val) =>
                    updateBalanceField(
                      'include_income_budgets_in_forecast',
                      val,
                    )
                  }
                />

                <ToggleRow
                  id="cfg-expense-budgets-forecast"
                  label="Orçamentos de despesas no saldo previsto"
                  description="Considera limites de despesa marcados para projeção no saldo previsto."
                  checked={draftConfig.include_expense_budgets_in_forecast}
                  onCheckedChange={(val) =>
                    updateBalanceField(
                      'include_expense_budgets_in_forecast',
                      val,
                    )
                  }
                />

                <div className="space-y-2 py-3">
                  <Label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Cálculo com orçamentos
                  </Label>
                  <div
                    role="radiogroup"
                    aria-label="Cálculo com orçamentos"
                    className="space-y-2"
                  >
                    {BUDGET_MODE_CARDS.map((card) => {
                      const active =
                        draftConfig.budget_forecast_mode === card.value;
                      return (
                        <button
                          key={card.value}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() =>
                            updateBalanceField(
                              'budget_forecast_mode',
                              card.value,
                            )
                          }
                          className={cn(
                            'flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-all cursor-pointer',
                            active
                              ? 'border-blue-500 bg-blue-50/70 ring-1 ring-blue-500/20 dark:border-blue-500/70 dark:bg-blue-950/35'
                              : 'border-[var(--border-hairline)] bg-[var(--surface-card)] hover:bg-slate-50 dark:hover:bg-slate-800/60',
                          )}
                        >
                          <span
                            className={cn(
                              'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors',
                              active
                                ? 'border-blue-600 bg-blue-600 text-white dark:border-blue-500 dark:bg-blue-500'
                                : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900',
                            )}
                          >
                            {active && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {card.title}
                            </p>
                            <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                              {card.description}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Seção 3: Gráfico (Sparkline do Hero) */}
          <section
            aria-label="Gráfico Sparkline do Hero"
            className="space-y-3"
          >
            <div className="flex items-center gap-2">
              <LineChartIcon className="h-4 w-4 text-amber-500" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Gráfico (Sparkline do Hero)
              </h3>
            </div>

            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subcard)]/40 px-4 py-1.5">
              <div className="divide-y divide-[var(--border-hairline)]">
                <ToggleRow
                  id="cfg-sparkline-enabled"
                  label="Exibir gráfico no Hero"
                  description="Mostra a evolução diária do saldo integrada ao banner principal."
                  checked={draftConfig.sparkline_enabled}
                  onCheckedChange={(val) =>
                    updateBalanceField('sparkline_enabled', val)
                  }
                />

                <ToggleRow
                  id="cfg-sparkline-show-y"
                  label="Exibir eixo Y"
                  description="Adiciona rótulos de escala monetária no eixo vertical (respeita modo privado)."
                  checked={draftConfig.sparkline_show_y_axis}
                  onCheckedChange={(val) =>
                    updateBalanceField('sparkline_show_y_axis', val)
                  }
                  disabled={sparklineSubDisabled}
                />

                <div className="space-y-3 py-3">
                  <SegmentedPill
                    label="Período"
                    value={draftConfig.sparkline_period}
                    options={SPARKLINE_PERIOD_OPTIONS}
                    onChange={(val) =>
                      updateBalanceField('sparkline_period', val)
                    }
                    disabled={sparklineSubDisabled}
                  />

                  <SegmentedPill
                    label="Eixo X"
                    value={draftConfig.sparkline_x_axis}
                    options={SPARKLINE_X_AXIS_OPTIONS}
                    onChange={(val) =>
                      updateBalanceField('sparkline_x_axis', val)
                    }
                    disabled={sparklineSubDisabled}
                  />

                  <SegmentedPill
                    label="Data de referência"
                    value={draftConfig.sparkline_date_reference}
                    options={SPARKLINE_DATE_REF_OPTIONS}
                    onChange={(val) =>
                      updateBalanceField('sparkline_date_reference', val)
                    }
                    disabled={sparklineSubDisabled}
                  />
                </div>

                <ToggleRow
                  id="cfg-sparkline-only-variable"
                  label="Considerar apenas variáveis"
                  description="Filtra o sparkline para exibir variações apenas de lançamentos variáveis."
                  checked={draftConfig.sparkline_only_variable}
                  onCheckedChange={(val) =>
                    updateBalanceField('sparkline_only_variable', val)
                  }
                  disabled={sparklineSubDisabled}
                />
              </div>
            </div>
          </section>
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
