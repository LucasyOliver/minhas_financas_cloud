import { apiRequest } from '@/api/client';
import type {
  BudgetArchiveIn,
  BudgetEvaluatedOut,
  BudgetIn,
  BudgetPatchIn,
  BudgetsListOut,
  BudgetType,
} from '@/types/budgets';

export interface BudgetsListParams {
  year?: number;
  month?: number;
  budget_type?: BudgetType;
  include_archived?: boolean;
  include_pending?: boolean;
}

export interface BudgetPeriodParams {
  year?: number;
  month?: number;
}

export const budgetsApi = {
  list: (params: BudgetsListParams = {}) =>
    apiRequest<BudgetsListOut>('/budgets', {
      params: {
        year: params.year,
        month: params.month,
        budget_type: params.budget_type,
        include_archived: params.include_archived,
        include_pending: params.include_pending,
      },
    }),

  create: (payload: BudgetIn, params?: BudgetPeriodParams) =>
    apiRequest<BudgetEvaluatedOut>('/budgets', {
      method: 'POST',
      body: payload,
      params: params
        ? {
            year: params.year,
            month: params.month,
          }
        : undefined,
    }),

  update: (
    budgetId: number,
    payload: BudgetPatchIn,
    params?: BudgetPeriodParams,
  ) =>
    apiRequest<BudgetEvaluatedOut>(`/budgets/${budgetId}`, {
      method: 'PATCH',
      body: payload,
      params: params
        ? {
            year: params.year,
            month: params.month,
          }
        : undefined,
    }),

  archive: (
    budgetId: number,
    payload: BudgetArchiveIn = {},
    params?: BudgetPeriodParams,
  ) =>
    apiRequest<BudgetEvaluatedOut>(`/budgets/${budgetId}/archive`, {
      method: 'POST',
      body: payload,
      params: params
        ? {
            year: params.year,
            month: params.month,
          }
        : undefined,
    }),

  restore: (budgetId: number, params?: BudgetPeriodParams) =>
    apiRequest<BudgetEvaluatedOut>(`/budgets/${budgetId}/restore`, {
      method: 'POST',
      params: params
        ? {
            year: params.year,
            month: params.month,
          }
        : undefined,
    }),
};
