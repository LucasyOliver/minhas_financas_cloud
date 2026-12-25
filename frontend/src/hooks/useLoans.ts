import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';

import { loansApi, type LoansListParams } from '@/api/loans';
import { useAppState } from '@/stores/appStore';
import type {
  LoanCreateIn,
  LoanPatchIn,
  LoanPaymentIn,
  LoanStatusIn,
} from '@/types/loans';

export function loansQueryKey(activeProfileId: number | null) {
  return ['loans', activeProfileId] as const;
}

function invalidateLoanBaseQueries(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: ['loans'] });
}

function invalidateLoanFinancialQueries(queryClient: QueryClient) {
  invalidateLoanBaseQueries(queryClient);
  queryClient.invalidateQueries({ queryKey: ['accounts'] });
  queryClient.invalidateQueries({ queryKey: ['transactions'] });
  queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  queryClient.invalidateQueries({ queryKey: ['balance-breakdown'] });
  queryClient.invalidateQueries({ queryKey: ['analytics'] });
  queryClient.invalidateQueries({ queryKey: ['budgets'] });
  queryClient.invalidateQueries({ queryKey: ['reports'] });
}

export function useLoans(params: LoansListParams = {}) {
  const { activeProfileId } = useAppState();
  return useQuery({
    queryKey: [...loansQueryKey(activeProfileId), params],
    queryFn: () => loansApi.list(params),
  });
}

export function useLoanDetail(loanId: number | null) {
  const { activeProfileId } = useAppState();
  return useQuery({
    queryKey: [...loansQueryKey(activeProfileId), 'detail', loanId],
    queryFn: () => loansApi.get(loanId as number),
    enabled: loanId !== null,
  });
}

export function useCreateLoan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: LoanCreateIn) => loansApi.create(payload),
    onSuccess: () => {
      invalidateLoanBaseQueries(queryClient);
    },
  });
}

export function useUpdateLoan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: LoanPatchIn }) =>
      loansApi.update(id, payload),
    onSuccess: () => {
      invalidateLoanBaseQueries(queryClient);
    },
  });
}

export function useDeleteLoan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => loansApi.remove(id),
    onSuccess: () => {
      invalidateLoanBaseQueries(queryClient);
    },
  });
}

export function useUpdateLoanStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: LoanStatusIn }) =>
      loansApi.updateStatus(id, payload),
    onSuccess: () => {
      invalidateLoanBaseQueries(queryClient);
    },
  });
}

export function useAddLoanPayment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      loanId,
      payload,
    }: {
      loanId: number;
      payload: LoanPaymentIn;
    }) => loansApi.addPayment(loanId, payload),
    onSuccess: (_data, variables) => {
      if (variables.payload.create_transaction) {
        invalidateLoanFinancialQueries(queryClient);
      } else {
        invalidateLoanBaseQueries(queryClient);
      }
    },
  });
}

export function useRemoveLoanPayment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      loanId,
      paymentId,
    }: {
      loanId: number;
      paymentId: number;
    }) => loansApi.removePayment(loanId, paymentId),
    onSuccess: () => {
      invalidateLoanBaseQueries(queryClient);
    },
  });
}
