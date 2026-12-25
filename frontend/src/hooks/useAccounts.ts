import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { accountsApi } from '@/api/accounts';
import { useAppState } from '@/stores/appStore';
import type {
  AccountIn,
  AccountPatchIn,
  AccountsListParams,
  AdjustBalanceIn,
} from '@/types/accounts';

export function accountsQueryKey(activeProfileId: number | null) {
  return ['accounts', activeProfileId] as const;
}

export function useAccounts(params: AccountsListParams = {}) {
  const { activeProfileId } = useAppState();
  return useQuery({
    queryKey: [...accountsQueryKey(activeProfileId), params],
    queryFn: () => accountsApi.list(params),
  });
}

export function useAccount(
  accountId: number | null,
  params?: { year?: number; month?: number },
) {
  const { activeProfileId } = useAppState();
  return useQuery({
    queryKey: [...accountsQueryKey(activeProfileId), 'detail', accountId, params ?? {}],
    queryFn: () => accountsApi.get(accountId as number, params),
    enabled: accountId !== null,
  });
}

export function useCreateAccount() {
  const queryClient = useQueryClient();
  const { activeProfileId } = useAppState();
  return useMutation({
    mutationFn: (payload: AccountIn) => accountsApi.create(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: accountsQueryKey(activeProfileId) });
      queryClient.invalidateQueries({
        queryKey: ['analytics', 'balance-projection'],
      });
    },
  });
}

export function useUpdateAccount() {
  const queryClient = useQueryClient();
  const { activeProfileId } = useAppState();
  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: AccountPatchIn }) =>
      accountsApi.update(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: accountsQueryKey(activeProfileId) });
      queryClient.invalidateQueries({
        queryKey: ['analytics', 'balance-projection'],
      });
    },
  });
}

export function useArchiveAccount() {
  const queryClient = useQueryClient();
  const { activeProfileId } = useAppState();
  return useMutation({
    mutationFn: (id: number) => accountsApi.toggleArchive(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: accountsQueryKey(activeProfileId) });
      queryClient.invalidateQueries({
        queryKey: ['analytics', 'balance-projection'],
      });
    },
  });
}

export function useAdjustAccountBalance() {
  const queryClient = useQueryClient();
  const { activeProfileId } = useAppState();
  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: AdjustBalanceIn }) =>
      accountsApi.adjustBalance(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: accountsQueryKey(activeProfileId) });
      queryClient.invalidateQueries({
        queryKey: ['analytics', 'balance-projection'],
      });
    },
  });
}

export function useReorderAccounts() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      accountIds,
      params,
    }: {
      accountIds: number[];
      params?: {
        year?: number;
        month?: number;
        include_archived?: boolean;
        profile_id?: number;
      };
    }) => accountsApi.reorder(accountIds, params),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}
