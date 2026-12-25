import { apiRequest } from '@/api/client';
import type {
  IndicatorCategoryFilter,
  IndicatorDetailOut,
  IndicatorPeriod,
  IndicatorsCatalogOut,
  MarketQuotesOut,
} from '@/types/market';

export function getIndicatorsCatalog(
  category: IndicatorCategoryFilter = 'all',
): Promise<IndicatorsCatalogOut> {
  return apiRequest<IndicatorsCatalogOut>('/market/indicators', {
    params: {
      category,
    },
  });
}

export function getIndicatorDetail(
  code: string,
  period: IndicatorPeriod = '1y',
  forceRefresh = false,
): Promise<IndicatorDetailOut> {
  return apiRequest<IndicatorDetailOut>(
    `/market/indicators/${encodeURIComponent(code)}`,
    {
      params: {
        period,
        force_refresh: forceRefresh ? true : undefined,
      },
    },
  );
}

export function getQuotes(forceRefresh = false): Promise<MarketQuotesOut> {
  return apiRequest<MarketQuotesOut>('/market/quotes', {
    params: {
      force_refresh: forceRefresh ? true : undefined,
    },
  });
}

export const marketApi = {
  getIndicatorsCatalog,
  getIndicatorDetail,
  getQuotes,
};
