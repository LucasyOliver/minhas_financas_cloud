import { apiRequest } from '@/api/client';
import type {
  GoalContributionIn,
  GoalContributionResultOut,
  GoalCreateIn,
  GoalDetailOut,
  GoalOut,
  GoalPatchIn,
  GoalSortBy,
  GoalsListOut,
  GoalStatus,
  GoalStatusIn,
} from '@/types/goals';

export interface GoalsListParams {
  status?: GoalStatus | 'all';
  sort_by?: GoalSortBy;
  search?: string;
}

export const goalsApi = {
  list: (params: GoalsListParams = {}) =>
    apiRequest<GoalsListOut>('/goals', {
      params: {
        status: params.status,
        sort_by: params.sort_by,
        search: params.search,
      },
    }),

  get: (goalId: number) => apiRequest<GoalDetailOut>(`/goals/${goalId}`),

  create: (payload: GoalCreateIn) =>
    apiRequest<GoalOut>('/goals', {
      method: 'POST',
      body: payload,
    }),

  update: (goalId: number, payload: GoalPatchIn) =>
    apiRequest<GoalOut>(`/goals/${goalId}`, {
      method: 'PATCH',
      body: payload,
    }),

  remove: (goalId: number) =>
    apiRequest<void>(`/goals/${goalId}`, {
      method: 'DELETE',
    }),

  updateStatus: (goalId: number, payload: GoalStatusIn) =>
    apiRequest<GoalOut>(`/goals/${goalId}/status`, {
      method: 'POST',
      body: payload,
    }),

  addContribution: (goalId: number, payload: GoalContributionIn) =>
    apiRequest<GoalContributionResultOut>(`/goals/${goalId}/contributions`, {
      method: 'POST',
      body: payload,
    }),

  removeContribution: (goalId: number, contributionId: number) =>
    apiRequest<GoalOut>(`/goals/${goalId}/contributions/${contributionId}`, {
      method: 'DELETE',
    }),
};
