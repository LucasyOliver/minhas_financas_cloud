from datetime import datetime
from typing import Literal

from ninja import Schema

IndicatorCategory = Literal['juros', 'inflacao', 'cambio']
IndicatorCategoryFilter = Literal['all', 'juros', 'inflacao', 'cambio']
IndicatorPeriod = Literal['3m', '6m', '1y', '5y']
MarketStatus = Literal['ok', 'stale', 'unavailable']


class IndicatorCatalogItemOut(Schema):
    code: str
    name: str
    category: IndicatorCategory
    unit: str
    variation_unit: str
    description: str
    series_id: int
    cached_latest_value: float | None = None
    cached_latest_date: str | None = None
    cached_fetched_at: datetime | None = None


class IndicatorsCatalogOut(Schema):
    items: list[IndicatorCatalogItemOut]


class IndicatorPointOut(Schema):
    date: str
    value: float


class IndicatorDetailOut(Schema):
    code: str
    name: str
    category: IndicatorCategory
    unit: str
    variation_unit: str
    description: str
    series_id: int
    period: IndicatorPeriod
    status: MarketStatus
    stale: bool
    latest_value: float | None = None
    latest_date: str | None = None
    previous_value: float | None = None
    period_start_value: float | None = None
    period_variation: float | None = None
    min_value: float | None = None
    max_value: float | None = None
    points: list[IndicatorPointOut]
    source_name: str
    source_url: str
    fetched_at: datetime | None = None
    error_message: str | None = None


class QuoteItemOut(Schema):
    code: str
    name: str
    unit: str
    price: float | None = None
    change_percent: float | None = None
    status: MarketStatus
    stale: bool
    source_name: str
    fetched_at: datetime | None = None
    error_message: str | None = None


class MarketQuotesOut(Schema):
    items: list[QuoteItemOut]
    updated_at: datetime | None = None
    partial_failure: bool
