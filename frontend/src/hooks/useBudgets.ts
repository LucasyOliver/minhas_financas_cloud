import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';

import { budgetsApi, type BudgetsListParams } from '@/api/budgets';
import { useAppState } from '@/stores/appStore';
import type {
  BudgetArchiveIn,
  BudgetIn,
  BudgetPatchIn,
} from '@/types/budgets';

export function budgetsQueryKey(activeProfileId: number | null) {
  return ['budgets', activeProfileId] as const;
}

function invalidateBudgetRelatedQueries(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: ['budgets'] });
  queryClient.invalidateQueries({ queryKey: ['dashboard'] });
}

export function useBudgets(params: BudgetsListParams = {}) {
  const { activeProfileId } = useAppState();
  return useQuery({
    queryKey: [...budgetsQueryKey(activeProfileId), params],
    queryFn: () => budgetsApi.list(params),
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
    mutationFn: ({ id, payload }: { id: number; payload: BudgetPatchIn }) =>
      budgetsApi.update(id, payload),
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
    }: {
      id: number;
      payload?: BudgetArchiveIn;
    }) => budgetsApi.archive(id, payload),
    onSuccess: () => {
      invalidateBudgetRelatedQueries(queryClient);
    },
  });
}
