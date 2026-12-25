import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { reportsApi } from '@/api/reports';
import { useAppState } from '@/stores/appStore';
import type { DateReference } from '@/types/budgets';
import type {
  AnalyticsTab,
  BalanceProjectionParams,
  EvolutionGranularity,
  ReportFilterIn,
  SavedFilterIn,
  SavedFilterPatchIn,
} from '@/types/reports';

export function useDashboard(params: {
  year: number;
  month: number;
  date_reference?: DateReference;
  include_pending?: boolean;
}) {
  const { activeProfileId } = useAppState();
  return useQuery({
    queryKey: ['dashboard', activeProfileId, params],
    queryFn: () => reportsApi.getDashboard(params),
  });
}

export function useBalanceBreakdown(
  params: {
    year: number;
    month: number;
    date_reference?: DateReference;
    include_pending?: boolean;
  },
  options?: { enabled?: boolean },
) {
  const { activeProfileId } = useAppState();
  return useQuery({
    queryKey: ['balance-breakdown', activeProfileId, params],
    queryFn: () => reportsApi.getBalanceBreakdown(params),
    enabled: options?.enabled ?? true,
  });
}

export function useAnalyticsOverview(
  params: {
    year: number;
    month: number;
    tab?: AnalyticsTab;
    date_reference?: DateReference;
    include_pending?: boolean;
  },
  enabled = true,
) {
  const { activeProfileId } = useAppState();
  return useQuery({
    queryKey: ['analytics', 'overview', activeProfileId, params],
    queryFn: () => reportsApi.getAnalyticsOverview(params),
    enabled,
  });
}

export function useBalanceProjection(
  params: BalanceProjectionParams = {},
  enabled = true,
) {
  const { activeProfileId } = useAppState();
  return useQuery({
    queryKey: ['analytics', 'balance-projection', activeProfileId, params],
    queryFn: () => reportsApi.getBalanceProjection(params),
    enabled,
    staleTime: 30_000,
  });
}

export function useCategoryEvolution(params: {
  category_id: number | null;
  year: number;
  month: number;
  granularity?: EvolutionGranularity;
  include_subcategories?: boolean;
  date_reference?: DateReference;
  include_pending?: boolean;
}) {
  const { activeProfileId } = useAppState();
  return useQuery({
    queryKey: ['analytics', 'category-evolution', activeProfileId, params],
    queryFn: () =>
      reportsApi.getCategoryEvolution({
        ...params,
        category_id: params.category_id as number,
      }),
    enabled: params.category_id !== null,
  });
}

export function useReportQuery(filter: ReportFilterIn | null) {
  const { activeProfileId } = useAppState();
  return useQuery({
    queryKey: ['reports', 'query', activeProfileId, filter],
    queryFn: () => reportsApi.queryReport(filter as ReportFilterIn),
    enabled: filter !== null,
  });
}

export function useSavedFilters() {
  const { activeProfileId } = useAppState();
  return useQuery({
    queryKey: ['reports', 'saved-filters', activeProfileId],
    queryFn: () => reportsApi.listSavedFilters(),
  });
}

export function useCreateSavedFilter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: SavedFilterIn) => reportsApi.createSavedFilter(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['reports', 'saved-filters'] });
    },
  });
}

export function useUpdateSavedFilter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: SavedFilterPatchIn }) =>
      reportsApi.updateSavedFilter(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['reports', 'saved-filters'] });
    },
  });
}

export function useDeleteSavedFilter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => reportsApi.deleteSavedFilter(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['reports', 'saved-filters'] });
    },
  });
}
