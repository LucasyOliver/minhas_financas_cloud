import { apiRequest } from '@/api/client';
import type {
  LoanCreateIn,
  LoanDetailOut,
  LoanDirectionFilter,
  LoanInstallmentToggleIn,
  LoanOut,
  LoanPatchIn,
  LoanPaymentIn,
  LoanPaymentResultOut,
  LoansListOut,
  LoanStatusFilter,
  LoanStatusIn,
} from '@/types/loans';

export interface LoansListParams {
  direction?: LoanDirectionFilter;
  status?: LoanStatusFilter;
  search?: string;
}

export const loansApi = {
  list: (params: LoansListParams = {}) =>
    apiRequest<LoansListOut>('/loans', {
      params: {
        direction: params.direction,
        status: params.status,
        search: params.search,
      },
    }),

  get: (loanId: number) => apiRequest<LoanDetailOut>(`/loans/${loanId}`),

  create: (payload: LoanCreateIn) =>
    apiRequest<LoanOut>('/loans', {
      method: 'POST',
      body: payload,
    }),

  update: (loanId: number, payload: LoanPatchIn) =>
    apiRequest<LoanOut>(`/loans/${loanId}`, {
      method: 'PATCH',
      body: payload,
    }),

  remove: (loanId: number) =>
    apiRequest<void>(`/loans/${loanId}`, {
      method: 'DELETE',
    }),

  updateStatus: (loanId: number, payload: LoanStatusIn) =>
    apiRequest<LoanOut>(`/loans/${loanId}/status`, {
      method: 'POST',
      body: payload,
    }),

  toggleInstallmentEffective: (
    loanId: number,
    transactionId: number,
    payload?: LoanInstallmentToggleIn,
  ) =>
    apiRequest<LoanDetailOut>(
      `/loans/${loanId}/installments/${transactionId}/toggle-effective`,
      {
        method: 'POST',
        body: payload ?? {},
      },
    ),

  addPayment: (loanId: number, payload: LoanPaymentIn) =>
    apiRequest<LoanPaymentResultOut>(`/loans/${loanId}/payments`, {
      method: 'POST',
      body: payload,
    }),

  removePayment: (loanId: number, paymentId: number) =>
    apiRequest<LoanOut>(`/loans/${loanId}/payments/${paymentId}`, {
      method: 'DELETE',
    }),
};
