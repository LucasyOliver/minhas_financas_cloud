import { apiRequest } from '@/api/client';
import type {
  AccountIn,
  AccountPatchIn,
  AccountReorderIn,
  AccountSummaryOut,
  AccountsListOut,
  AccountsListParams,
  AdjustBalanceIn,
} from '@/types/accounts';

export const accountsApi = {
  list: (params: AccountsListParams = {}) =>
    apiRequest<AccountsListOut>('/accounts', {
      params: {
        year: params.year,
        month: params.month,
        search: params.search,
        include_archived: params.include_archived,
      },
    }),

  get: (accountId: number, params?: { year?: number; month?: number }) =>
    apiRequest<AccountSummaryOut>(`/accounts/${accountId}`, {
      params: {
        year: params?.year,
        month: params?.month,
      },
    }),

  create: (payload: AccountIn) =>
    apiRequest<AccountSummaryOut>('/accounts', {
      method: 'POST',
      body: payload,
    }),

  update: (accountId: number, payload: AccountPatchIn) =>
    apiRequest<AccountSummaryOut>(`/accounts/${accountId}`, {
      method: 'PATCH',
      body: payload,
    }),

  toggleArchive: (accountId: number) =>
    apiRequest<AccountSummaryOut>(`/accounts/${accountId}/archive`, {
      method: 'POST',
    }),

  adjustBalance: (accountId: number, payload: AdjustBalanceIn) =>
    apiRequest<AccountSummaryOut>(`/accounts/${accountId}/adjust-balance`, {
      method: 'POST',
      body: payload,
    }),

  reorder: (
    accountIds: number[],
    params?: {
      year?: number;
      month?: number;
      include_archived?: boolean;
      profile_id?: number;
    },
  ) => {
    const payload: AccountReorderIn = { account_ids: accountIds };
    return apiRequest<AccountSummaryOut[]>('/accounts/reorder', {
      method: 'PATCH',
      params: {
        year: params?.year,
        month: params?.month,
        include_archived: params?.include_archived,
        profile_id: params?.profile_id,
      },
      body: payload,
    });
  },
};
