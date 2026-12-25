import { authApi } from '@/api/auth';
import { apiRequest, getStoredProfileId } from '@/api/client';
import type { DateReference } from '@/types/budgets';
import { ApiError, type ApiErrorPayload } from '@/types/common';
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

  exportCsv: async (filter: ReportFilterIn): Promise<void> => {
    const csrfToken = await authApi.ensureCsrf();
    const headers = new Headers({
      'Content-Type': 'application/json',
    });
    if (csrfToken) {
      headers.set('X-CSRFToken', csrfToken);
    }
    const profileId = getStoredProfileId();
    if (profileId !== null) {
      headers.set('X-Profile-Id', String(profileId));
    }

    const response = await fetch('/api/v1/reports/export', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify(filter),
    });

    if (!response.ok) {
      if (response.status === 401) {
        window.dispatchEvent(new CustomEvent('mf:unauthorized'));
      }
      const contentType = response.headers.get('content-type') ?? '';
      const data = contentType.includes('application/json')
        ? await response.json()
        : await response.text();
      const payload: ApiErrorPayload =
        typeof data === 'object' && data !== null && 'detail' in data
          ? (data as ApiErrorPayload)
          : {
              code: 'HTTP_ERROR',
              detail:
                typeof data === 'string' && data
                  ? data
                  : `Erro HTTP ${response.status}`,
            };
      throw new ApiError(
        response.status,
        payload.code ?? 'HTTP_ERROR',
        payload.detail,
        payload,
      );
    }

    const disposition = response.headers.get('content-disposition') ?? '';
    let filename = 'relatorio.csv';
    const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
    const basicMatch = /filename="?([^";]+)"?/i.exec(disposition);
    if (utf8Match?.[1]) {
      try {
        filename = decodeURIComponent(utf8Match[1].trim());
      } catch {
        filename = utf8Match[1].trim();
      }
    } else if (basicMatch?.[1]) {
      filename = basicMatch[1].trim();
    }

    const blob = await response.blob();
    const blobUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => window.URL.revokeObjectURL(blobUrl), 1000);
  },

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
