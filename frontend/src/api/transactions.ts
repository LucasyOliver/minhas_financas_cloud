import { apiRequest, getStoredProfileId } from '@/api/client';
import type { AccountSummaryOut, AdjustBalanceIn } from '@/types/accounts';
import type {
  BatchEffectiveIn,
  RecurrenceScope,
  ToggleEffectiveIn,
  TransactionBatchDeleteIn,
  TransactionBatchResultOut,
  TransactionBatchUpdateIn,
  TransactionCreateIn,
  TransactionListOut,
  TransactionOut,
  TransactionPatchIn,
  TransactionsListParams,
} from '@/types/transactions';

function buildTransactionsListPath(params: TransactionsListParams): string {
  const searchParams = new URLSearchParams();

  const appendIfDefined = (
    key: string,
    value: string | number | boolean | undefined | null,
  ) => {
    if (value !== undefined && value !== null && value !== '') {
      searchParams.set(key, String(value));
    }
  };

  appendIfDefined('year', params.year);
  appendIfDefined('month', params.month);
  appendIfDefined('date_start', params.date_start);
  appendIfDefined('date_end', params.date_end);
  appendIfDefined('date_reference', params.date_reference);
  appendIfDefined('type', params.type);
  appendIfDefined('status', params.status);
  appendIfDefined('recurrence_type', params.recurrence_type);
  appendIfDefined('account_id', params.account_id);
  appendIfDefined('credit_card_id', params.credit_card_id);
  appendIfDefined('invoice_id', params.invoice_id);
  appendIfDefined('category_id', params.category_id);
  if (params.debit_only) {
    searchParams.set('debit_only', 'true');
  }
  if (params.credit_only) {
    searchParams.set('credit_only', 'true');
  }
  appendIfDefined('search', params.search);
  appendIfDefined('sort_by', params.sort_by);
  appendIfDefined('page', params.page);
  appendIfDefined('page_size', params.page_size);

  if (params.tag_ids && params.tag_ids.length > 0) {
    for (const tagId of params.tag_ids) {
      searchParams.append('tag_ids', String(tagId));
    }
  }

  const query = searchParams.toString();
  return query ? `/transactions?${query}` : '/transactions';
}

export function adjustBalance(accountId: number, payload: AdjustBalanceIn) {
  return apiRequest<AccountSummaryOut>(`/accounts/${accountId}/adjust-balance`, {
    method: 'POST',
    body: payload,
  });
}

export const transactionsApi = {
  list: (params: TransactionsListParams = {}) =>
    apiRequest<TransactionListOut>(buildTransactionsListPath(params)),

  get: (txId: number) => apiRequest<TransactionOut>(`/transactions/${txId}`),

  create: (payload: TransactionCreateIn) =>
    apiRequest<TransactionOut>('/transactions', {
      method: 'POST',
      body: payload,
    }),

  update: (
    txId: number,
    payload: TransactionPatchIn,
    scope: RecurrenceScope = 'only_this',
  ) =>
    apiRequest<TransactionOut>(`/transactions/${txId}`, {
      method: 'PATCH',
      params: { scope },
      body: payload,
    }),

  remove: (txId: number, scope: RecurrenceScope = 'only_this') =>
    apiRequest<void>(`/transactions/${txId}`, {
      method: 'DELETE',
      params: { scope },
    }),

  toggleEffective: (txId: number, payload: ToggleEffectiveIn) =>
    apiRequest<TransactionOut>(`/transactions/${txId}/toggle-effective`, {
      method: 'POST',
      body: payload,
    }),

  batchEffective: (payload: BatchEffectiveIn) =>
    apiRequest<unknown>('/transactions/batch-effective', {
      method: 'POST',
      body: payload,
    }),

  batchUpdate: (payload: TransactionBatchUpdateIn) =>
    apiRequest<TransactionBatchResultOut>('/transactions/batch-update', {
      method: 'POST',
      body: payload,
    }),

  batchDelete: (payload: TransactionBatchDeleteIn) =>
    apiRequest<TransactionBatchResultOut>('/transactions/batch-delete', {
      method: 'POST',
      body: payload,
    }),

  uploadAttachment: (txId: number, file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return apiRequest<TransactionOut>(`/transactions/${txId}/attachment`, {
      method: 'POST',
      body: formData,
    });
  },

  getAttachmentUrl: (txId: number, profileId?: number | null) => {
    const resolvedProfileId = profileId ?? getStoredProfileId();
    const base = `/api/v1/transactions/${txId}/attachment`;
    return resolvedProfileId !== null ? `${base}?profile_id=${resolvedProfileId}` : base;
  },

  removeAttachment: (txId: number) =>
    apiRequest<TransactionOut | void>(`/transactions/${txId}/attachment`, {
      method: 'DELETE',
    }),

  adjustBalance,
};
