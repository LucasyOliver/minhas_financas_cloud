import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';

import {
  budgetsApi,
  type BudgetPeriodParams,
  type BudgetsListParams,
} from '@/api/budgets';
import { useAppState } from '@/stores/appStore';
import type {
  BudgetArchiveIn,
  BudgetIn,
  BudgetPatchIn,
} from '@/types/budgets';

export interface UseBudgetsParams extends BudgetsListParams {
  includeArchived?: boolean;
}

export function budgetsQueryKey(activeProfileId: number | null) {
  return ['budgets', activeProfileId] as const;
}

function invalidateBudgetRelatedQueries(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: ['budgets'] });
  queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  queryClient.invalidateQueries({ queryKey: ['balance-breakdown'] });
  queryClient.invalidateQueries({
    queryKey: ['analytics', 'balance-projection'],
  });
}

export function useBudgets(params: UseBudgetsParams = {}) {
  const { activeProfileId } = useAppState();
  const { includeArchived, include_archived, ...rest } = params;
  const resolvedIncludeArchived = include_archived ?? includeArchived;
  const queryParams: BudgetsListParams = {
    ...rest,
    ...(resolvedIncludeArchived !== undefined
      ? { include_archived: resolvedIncludeArchived }
      : {}),
  };

  return useQuery({
    queryKey: [...budgetsQueryKey(activeProfileId), queryParams],
    queryFn: () => budgetsApi.list(queryParams),
  });
}

export function useCreateBudget() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: BudgetIn) => budgetsApi.create(payload),
    onSuccess: () => {
      invalidateBudgetRelatedQueries(queryClient);
    },
  });
}

export function useUpdateBudget() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
      params,
    }: {
      id: number;
      payload: BudgetPatchIn;
      params?: BudgetPeriodParams;
    }) => budgetsApi.update(id, payload, params),
    onSuccess: () => {
      invalidateBudgetRelatedQueries(queryClient);
    },
  });
}

export function useArchiveBudget() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
      params,
    }: {
      id: number;
      payload?: BudgetArchiveIn;
      params?: BudgetPeriodParams;
    }) => budgetsApi.archive(id, payload, params),
    onSuccess: () => {
      invalidateBudgetRelatedQueries(queryClient);
    },
  });
}

export function useRestoreBudget() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      year,
      month,
    }: {
      id: number;
      year?: number;
      month?: number;
    }) => budgetsApi.restore(id, { year, month }),
    onSuccess: () => {
      invalidateBudgetRelatedQueries(queryClient);
    },
  });
}
