import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';

import { adjustBalance, transactionsApi } from '@/api/transactions';
import { useAppState } from '@/stores/appStore';
import type { AdjustBalanceIn } from '@/types/accounts';
import type {
  BatchEffectiveIn,
  RecurrenceScope,
  ToggleEffectiveIn,
  TransactionBatchDeleteIn,
  TransactionBatchUpdateIn,
  TransactionCreateIn,
  TransactionPatchIn,
  TransactionsListParams,
} from '@/types/transactions';

export function transactionsQueryKey(activeProfileId: number | null) {
  return ['transactions', activeProfileId] as const;
}

function invalidateFinancialQueries(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: ['transactions'] });
  queryClient.invalidateQueries({ queryKey: ['accounts'] });
  queryClient.invalidateQueries({ queryKey: ['cards'] });
  queryClient.invalidateQueries({ queryKey: ['budgets'] });
  queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  queryClient.invalidateQueries({ queryKey: ['balance-breakdown'] });
  queryClient.invalidateQueries({ queryKey: ['analytics'] });
  queryClient.invalidateQueries({ queryKey: ['reports'] });
  queryClient.invalidateQueries({ queryKey: ['categories'] });
  queryClient.invalidateQueries({ queryKey: ['tags'] });
  queryClient.invalidateQueries({ queryKey: ['loans'] });
}

export function useTransactions(params: TransactionsListParams = {}) {
  const { activeProfileId } = useAppState();
  return useQuery({
    queryKey: [...transactionsQueryKey(activeProfileId), params],
    queryFn: () => transactionsApi.list(params),
  });
}

export function useTransaction(txId: number | null) {
  const { activeProfileId } = useAppState();
  return useQuery({
    queryKey: [...transactionsQueryKey(activeProfileId), 'detail', txId],
    queryFn: () => transactionsApi.get(txId as number),
    enabled: txId !== null,
  });
}

export function useCreateTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: TransactionCreateIn) => transactionsApi.create(payload),
    onSuccess: () => {
      invalidateFinancialQueries(queryClient);
    },
  });
}

export function useUpdateTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
      scope = 'only_this',
    }: {
      id: number;
      payload: TransactionPatchIn;
      scope?: RecurrenceScope;
    }) => transactionsApi.update(id, payload, scope),
    onSuccess: () => {
      invalidateFinancialQueries(queryClient);
    },
  });
}

export function useDeleteTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      scope = 'only_this',
    }: {
      id: number;
      scope?: RecurrenceScope;
    }) => transactionsApi.remove(id, scope),
    onSuccess: () => {
      invalidateFinancialQueries(queryClient);
    },
  });
}

export function useToggleTransactionEffective() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number;
      payload: ToggleEffectiveIn;
    }) => transactionsApi.toggleEffective(id, payload),
    onSuccess: () => {
      invalidateFinancialQueries(queryClient);
    },
  });
}

export function useBatchTransactionEffective() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: BatchEffectiveIn) =>
      transactionsApi.batchEffective(payload),
    onSuccess: () => {
      invalidateFinancialQueries(queryClient);
    },
  });
}

export function useBatchUpdateTransactions() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: TransactionBatchUpdateIn) =>
      transactionsApi.batchUpdate(payload),
    onSuccess: () => {
      invalidateFinancialQueries(queryClient);
    },
  });
}

export function useBatchDeleteTransactions() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: TransactionBatchDeleteIn) =>
      transactionsApi.batchDelete(payload),
    onSuccess: () => {
      invalidateFinancialQueries(queryClient);
    },
  });
}

export function useUploadTransactionAttachment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, file }: { id: number; file: File }) =>
      transactionsApi.uploadAttachment(id, file),
    onSuccess: () => {
      invalidateFinancialQueries(queryClient);
    },
  });
}

export function useDeleteTransactionAttachment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => transactionsApi.removeAttachment(id),
    onSuccess: () => {
      invalidateFinancialQueries(queryClient);
    },
  });
}

export function useAdjustAccountBalance() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number;
      payload: AdjustBalanceIn;
    }) => adjustBalance(id, payload),
    onSuccess: () => {
      invalidateFinancialQueries(queryClient);
    },
  });
}
