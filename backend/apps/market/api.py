from django.http import HttpRequest
from ninja import Router

from apps.market.schemas import (
    IndicatorCategoryFilter,
    IndicatorDetailOut,
    IndicatorPeriod,
    IndicatorsCatalogOut,
    MarketQuotesOut,
)
from apps.market.services import market_service

router = Router(tags=['Market'])


@router.get('/indicators', response=IndicatorsCatalogOut)
def list_indicators(
    request: HttpRequest,
    category: IndicatorCategoryFilter = 'all',
):
    return market_service.list_indicators_catalog(category=category)


@router.get('/indicators/{code}', response=IndicatorDetailOut)
def get_indicator(
    request: HttpRequest,
    code: str,
    period: IndicatorPeriod = '1y',
    force_refresh: bool = False,
):
    return market_service.get_indicator_detail(
        code=code,
        period=period,
        force_refresh=force_refresh,
    )


@router.get('/quotes', response=MarketQuotesOut)
def list_quotes(
    request: HttpRequest,
    force_refresh: bool = False,
):
    return market_service.get_market_quotes(force_refresh=force_refresh)
