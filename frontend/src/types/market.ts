export type IndicatorCategory = 'juros' | 'inflacao' | 'cambio';

export type IndicatorCategoryFilter = 'all' | IndicatorCategory;

export type IndicatorPeriod = '3m' | '6m' | '1y' | '5y';

export type MarketStatus = 'ok' | 'stale' | 'unavailable';

export type IndicatorVariationUnit = 'p.p.' | '%';

export interface IndicatorCatalogItemOut {
  code: string;
  name: string;
  category: IndicatorCategory;
  unit: string;
  variation_unit: IndicatorVariationUnit | string;
  description: string;
  series_id: number;
  cached_latest_value: number | null;
  cached_latest_date: string | null;
  cached_fetched_at: string | null;
}

export interface IndicatorsCatalogOut {
  items: IndicatorCatalogItemOut[];
}

export interface IndicatorPointOut {
  date: string;
  value: number;
}

export interface IndicatorDetailOut {
  code: string;
  name: string;
  category: IndicatorCategory;
  unit: string;
  variation_unit: IndicatorVariationUnit | string;
  description: string;
  series_id: number;
  period: IndicatorPeriod;
  status: MarketStatus;
  stale: boolean;
  latest_value: number | null;
  latest_date: string | null;
  previous_value: number | null;
  period_start_value: number | null;
  period_variation: number | null;
  min_value: number | null;
  max_value: number | null;
  points: IndicatorPointOut[];
  source_name: string;
  source_url: string;
  fetched_at: string | null;
  error_message: string | null;
}

export type QuoteCode = 'USD' | 'EUR' | 'BTC' | 'IBOV';

export interface QuoteItemOut {
  code: QuoteCode;
  name: string;
  unit: 'R$' | 'pts' | string;
  price: number | null;
  change_percent: number | null;
  status: MarketStatus;
  stale: boolean;
  source_name: string;
  fetched_at: string | null;
  error_message: string | null;
}

export interface MarketQuotesOut {
  items: QuoteItemOut[];
  updated_at: string | null;
  partial_failure: boolean;
}
