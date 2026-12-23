import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';

import { cardsApi } from '@/api/cards';
import { useAppState } from '@/stores/appStore';
import type {
  CardsListParams,
  CreditCardIn,
  CreditCardPatchIn,
  InvoicePaymentIn,
} from '@/types/cards';

export function cardsQueryKey(activeProfileId: number | null) {
  return ['cards', activeProfileId] as const;
}

export function invoiceDetailQueryKey(
  activeProfileId: number | null,
  cardId: number | null,
  year: number,
  month: number,
) {
  return ['cards', activeProfileId, 'invoice', cardId, year, month] as const;
}

function invalidateCardRelatedQueries(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: ['cards'] });
  queryClient.invalidateQueries({ queryKey: ['accounts'] });
  queryClient.invalidateQueries({ queryKey: ['transactions'] });
  queryClient.invalidateQueries({ queryKey: ['budgets'] });
  queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  queryClient.invalidateQueries({ queryKey: ['analytics'] });
  queryClient.invalidateQueries({ queryKey: ['reports'] });
}

export function useCards(params: CardsListParams = {}) {
  const { activeProfileId } = useAppState();
  return useQuery({
    queryKey: [...cardsQueryKey(activeProfileId), params],
    queryFn: () => cardsApi.list(params),
  });
}

export function useInvoiceDetail(
  cardId: number | null,
  year: number,
  month: number,
) {
  const { activeProfileId } = useAppState();
  return useQuery({
    queryKey: invoiceDetailQueryKey(activeProfileId, cardId, year, month),
    queryFn: () => cardsApi.getInvoiceDetail(cardId as number, year, month),
    enabled: cardId !== null,
  });
}

export function useCreateCard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreditCardIn) => cardsApi.create(payload),
    onSuccess: () => {
      invalidateCardRelatedQueries(queryClient);
    },
  });
}

export function useUpdateCard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: CreditCardPatchIn }) =>
      cardsApi.update(id, payload),
    onSuccess: () => {
      invalidateCardRelatedQueries(queryClient);
    },
  });
}

export function useArchiveCard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => cardsApi.toggleArchive(id),
    onSuccess: () => {
      invalidateCardRelatedQueries(queryClient);
    },
  });
}

export function usePayInvoice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      invoiceId,
      payload,
    }: {
      invoiceId: number;
      payload: InvoicePaymentIn;
    }) => cardsApi.payInvoice(invoiceId, payload),
    onSuccess: () => {
      invalidateCardRelatedQueries(queryClient);
    },
  });
}

export function useReopenInvoice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invoiceId: number) => cardsApi.reopenInvoice(invoiceId),
    onSuccess: () => {
      invalidateCardRelatedQueries(queryClient);
    },
  });
}

export function useCloseInvoice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invoiceId: number) => cardsApi.closeInvoice(invoiceId),
    onSuccess: () => {
      invalidateCardRelatedQueries(queryClient);
    },
  });
}
