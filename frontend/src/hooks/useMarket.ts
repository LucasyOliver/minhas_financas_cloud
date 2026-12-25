import * as React from 'react';
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import {
  getIndicatorDetail,
  getIndicatorsCatalog,
  getQuotes,
} from '@/api/market';
import type {
  IndicatorCategoryFilter,
  IndicatorDetailOut,
  IndicatorPeriod,
  IndicatorsCatalogOut,
  MarketQuotesOut,
} from '@/types/market';

const INDICATORS_STALE_TIME_MS = 15 * 60_000;
const QUOTES_STALE_TIME_MS = 5 * 60_000;

export const marketKeys = {
  all: ['market'] as const,
  catalog: (category: IndicatorCategoryFilter) =>
    ['market', 'indicators', 'catalog', category] as const,
  detail: (code: string, period: IndicatorPeriod) =>
    ['market', 'indicators', 'detail', code, period] as const,
  quotes: () => ['market', 'quotes'] as const,
};

export function useIndicatorsCatalog(
  category: IndicatorCategoryFilter = 'all',
) {
  return useQuery({
    queryKey: marketKeys.catalog(category),
    queryFn: () => getIndicatorsCatalog(category),
    staleTime: INDICATORS_STALE_TIME_MS,
    placeholderData: keepPreviousData,
  });
}

export function useIndicatorDetail(
  code: string,
  period: IndicatorPeriod = '1y',
) {
  const queryClient = useQueryClient();
  const [isRefreshing, setIsRefreshing] = React.useState(false);

  const query = useQuery({
    queryKey: marketKeys.detail(code, period),
    queryFn: () => getIndicatorDetail(code, period, false),
    enabled: Boolean(code),
    staleTime: INDICATORS_STALE_TIME_MS,
  });

  const forceRefresh = React.useCallback(async (): Promise<
    IndicatorDetailOut | undefined
  > => {
    if (!code) {
      return undefined;
    }
    setIsRefreshing(true);
    try {
      const fresh = await getIndicatorDetail(code, period, true);
      queryClient.setQueryData<IndicatorDetailOut>(
        marketKeys.detail(code, period),
        fresh,
      );

      // Atualiza também o último valor em cache no catálogo já carregado sem refazer request
      if (fresh.latest_value !== null) {
        queryClient.setQueriesData<IndicatorsCatalogOut>(
          { queryKey: ['market', 'indicators', 'catalog'] },
          (existing) => {
            if (!existing) return existing;
            return {
              ...existing,
              items: existing.items.map((item) =>
                item.code === fresh.code
                  ? {
                      ...item,
                      cached_latest_value: fresh.latest_value,
                      cached_latest_date: fresh.latest_date,
                      cached_fetched_at: fresh.fetched_at,
                    }
                  : item,
              ),
            };
          },
        );
      }
      return fresh;
    } finally {
      setIsRefreshing(false);
    }
  }, [code, period, queryClient]);

  return {
    ...query,
    forceRefresh,
    isRefreshing,
  };
}

export function useMarketQuotes(enabled = true) {
  const queryClient = useQueryClient();
  const [isRefreshing, setIsRefreshing] = React.useState(false);

  const query = useQuery({
    queryKey: marketKeys.quotes(),
    queryFn: () => getQuotes(false),
    enabled,
    staleTime: QUOTES_STALE_TIME_MS,
  });

  const forceRefresh = React.useCallback(async (): Promise<MarketQuotesOut> => {
    setIsRefreshing(true);
    try {
      const fresh = await getQuotes(true);
      queryClient.setQueryData<MarketQuotesOut>(marketKeys.quotes(), fresh);
      return fresh;
    } finally {
      setIsRefreshing(false);
    }
  }, [queryClient]);

  return {
    ...query,
    forceRefresh,
    isRefreshing,
  };
}
