import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';

import { goalsApi, type GoalsListParams } from '@/api/goals';
import { useAppState } from '@/stores/appStore';
import type {
  GoalContributionIn,
  GoalCreateIn,
  GoalPatchIn,
  GoalStatusIn,
} from '@/types/goals';

export function goalsQueryKey(activeProfileId: number | null) {
  return ['goals', activeProfileId] as const;
}

function invalidateGoalBaseQueries(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: ['goals'] });
  queryClient.invalidateQueries({ queryKey: ['dashboard'] });
}

function invalidateGoalFinancialQueries(queryClient: QueryClient) {
  invalidateGoalBaseQueries(queryClient);
  queryClient.invalidateQueries({ queryKey: ['accounts'] });
  queryClient.invalidateQueries({ queryKey: ['transactions'] });
  queryClient.invalidateQueries({ queryKey: ['balance-breakdown'] });
  queryClient.invalidateQueries({ queryKey: ['analytics'] });
  queryClient.invalidateQueries({ queryKey: ['budgets'] });
  queryClient.invalidateQueries({ queryKey: ['reports'] });
}

export function useGoals(params: GoalsListParams = {}) {
  const { activeProfileId } = useAppState();
  return useQuery({
    queryKey: [...goalsQueryKey(activeProfileId), params],
    queryFn: () => goalsApi.list(params),
  });
}

export function useGoalDetail(goalId: number | null) {
  const { activeProfileId } = useAppState();
  return useQuery({
    queryKey: [...goalsQueryKey(activeProfileId), 'detail', goalId],
    queryFn: () => goalsApi.get(goalId as number),
    enabled: goalId !== null,
  });
}

export function useCreateGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: GoalCreateIn) => goalsApi.create(payload),
    onSuccess: () => {
      invalidateGoalBaseQueries(queryClient);
    },
  });
}

export function useUpdateGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: GoalPatchIn }) =>
      goalsApi.update(id, payload),
    onSuccess: () => {
      invalidateGoalBaseQueries(queryClient);
    },
  });
}

export function useDeleteGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => goalsApi.remove(id),
    onSuccess: () => {
      invalidateGoalBaseQueries(queryClient);
    },
  });
}

export function useUpdateGoalStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: GoalStatusIn }) =>
      goalsApi.updateStatus(id, payload),
    onSuccess: () => {
      invalidateGoalBaseQueries(queryClient);
    },
  });
}

export function useAddGoalContribution() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      goalId,
      payload,
    }: {
      goalId: number;
      payload: GoalContributionIn;
    }) => goalsApi.addContribution(goalId, payload),
    onSuccess: (_data, variables) => {
      if (variables.payload.create_transaction) {
        invalidateGoalFinancialQueries(queryClient);
      } else {
        invalidateGoalBaseQueries(queryClient);
      }
    },
  });
}

export function useRemoveGoalContribution() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      goalId,
      contributionId,
    }: {
      goalId: number;
      contributionId: number;
    }) => goalsApi.removeContribution(goalId, contributionId),
    onSuccess: () => {
      invalidateGoalBaseQueries(queryClient);
    },
  });
}
