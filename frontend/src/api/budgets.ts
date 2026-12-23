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
}

export const budgetsApi = {
  list: (params: BudgetsListParams = {}) =>
    apiRequest<BudgetsListOut>('/budgets', {
      params: {
        year: params.year,
        month: params.month,
        budget_type: params.budget_type,
      },
    }),

  create: (payload: BudgetIn) =>
    apiRequest<BudgetEvaluatedOut>('/budgets', {
      method: 'POST',
      body: payload,
    }),

  update: (budgetId: number, payload: BudgetPatchIn) =>
    apiRequest<BudgetEvaluatedOut>(`/budgets/${budgetId}`, {
      method: 'PATCH',
      body: payload,
    }),

  archive: (budgetId: number, payload: BudgetArchiveIn = {}) =>
    apiRequest<BudgetEvaluatedOut>(`/budgets/${budgetId}/archive`, {
      method: 'POST',
      body: payload,
    }),
};
