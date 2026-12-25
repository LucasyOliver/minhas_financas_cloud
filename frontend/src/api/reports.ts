import { apiRequest } from '@/api/client';
import type { DateReference } from '@/types/budgets';
import type {
  AnalyticsOverviewOut,
  AnalyticsTab,
  BalanceBreakdownOut,
  BalanceProjectionOut,
  BalanceProjectionParams,
  CategoryEvolutionOut,
  DashboardOut,
  EvolutionGranularity,
  ReportFilterIn,
  ReportQueryOut,
  SavedFilterIn,
  SavedFilterOut,
  SavedFilterPatchIn,
} from '@/types/reports';

export const reportsApi = {
  getDashboard: (params: {
    year: number;
    month: number;
    date_reference?: DateReference;
    include_pending?: boolean;
  }) =>
    apiRequest<DashboardOut>('/dashboard', {
      params,
    }),

  getBalanceBreakdown: (params: {
    year: number;
    month: number;
    date_reference?: DateReference;
    include_pending?: boolean;
  }) =>
    apiRequest<BalanceBreakdownOut>('/dashboard/balance-breakdown', {
      params,
    }),

  getAnalyticsOverview: (params: {
    year: number;
    month: number;
    tab?: AnalyticsTab;
    date_reference?: DateReference;
    include_pending?: boolean;
  }) =>
    apiRequest<AnalyticsOverviewOut>('/analytics/overview', {
      params,
    }),

  getCategoryEvolution: (params: {
    category_id: number;
    year: number;
    month: number;
    granularity?: EvolutionGranularity;
    include_subcategories?: boolean;
    date_reference?: DateReference;
    include_pending?: boolean;
  }) =>
    apiRequest<CategoryEvolutionOut>('/analytics/category-evolution', {
      params,
    }),

  getBalanceProjection: (params: BalanceProjectionParams = {}) =>
    apiRequest<BalanceProjectionOut>('/analytics/projection', {
      params: { ...params },
    }),

  queryReport: (payload: ReportFilterIn) =>
    apiRequest<ReportQueryOut>('/reports/query', {
      method: 'POST',
      body: payload,
    }),

  listSavedFilters: () => apiRequest<SavedFilterOut[]>('/reports/saved-filters'),

  createSavedFilter: (payload: SavedFilterIn) =>
    apiRequest<SavedFilterOut>('/reports/saved-filters', {
      method: 'POST',
      body: payload,
    }),

  updateSavedFilter: (filterId: number, payload: SavedFilterPatchIn) =>
    apiRequest<SavedFilterOut>(`/reports/saved-filters/${filterId}`, {
      method: 'PATCH',
      body: payload,
    }),

  deleteSavedFilter: (filterId: number) =>
    apiRequest<void>(`/reports/saved-filters/${filterId}`, {
      method: 'DELETE',
    }),
};
