import { apiRequest } from '@/api/client';
import type {
  CardOverviewOut,
  CardsListOut,
  CardsListParams,
  CreditCardIn,
  CreditCardPatchIn,
  InvoiceDetailOut,
  InvoicePaymentIn,
  InvoicePaymentOut,
  InvoiceSummaryOut,
} from '@/types/cards';

export const cardsApi = {
  list: (params: CardsListParams = {}) =>
    apiRequest<CardsListOut>('/cards', {
      params: {
        year: params.year,
        month: params.month,
        include_archived: params.include_archived,
      },
    }),

  create: (payload: CreditCardIn) =>
    apiRequest<CardOverviewOut>('/cards', {
      method: 'POST',
      body: payload,
    }),

  update: (cardId: number, payload: CreditCardPatchIn) =>
    apiRequest<CardOverviewOut>(`/cards/${cardId}`, {
      method: 'PATCH',
      body: payload,
    }),

  toggleArchive: (cardId: number) =>
    apiRequest<CardOverviewOut>(`/cards/${cardId}/archive`, {
      method: 'POST',
    }),

  getInvoiceDetail: (cardId: number, year: number, month: number) =>
    apiRequest<InvoiceDetailOut>(`/cards/${cardId}/invoices/${year}/${month}`),

  payInvoice: (invoiceId: number, payload: InvoicePaymentIn) =>
    apiRequest<InvoicePaymentOut>(`/cards/invoices/${invoiceId}/payments`, {
      method: 'POST',
      body: payload,
    }),

  reopenInvoice: (invoiceId: number) =>
    apiRequest<InvoiceSummaryOut>(`/cards/invoices/${invoiceId}/reopen`, {
      method: 'POST',
    }),

  closeInvoice: (invoiceId: number) =>
    apiRequest<InvoiceSummaryOut>(`/cards/invoices/${invoiceId}/close`, {
      method: 'POST',
    }),
};
