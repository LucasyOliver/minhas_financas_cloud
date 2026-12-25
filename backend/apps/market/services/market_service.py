import calendar
import logging
from datetime import date, datetime, timedelta
from typing import Any

from core.exceptions import DomainError
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.market.models import MarketCacheCategory, MarketCacheEntry
from apps.market.schemas import (
    IndicatorCatalogItemOut,
    IndicatorCategoryFilter,
    IndicatorDetailOut,
    IndicatorPeriod,
    IndicatorPointOut,
    IndicatorsCatalogOut,
    MarketQuotesOut,
    MarketStatus,
    QuoteItemOut,
)
from apps.market.services.bcb_client import (
    INDICATOR_BY_CODE,
    INDICATOR_CATALOG,
    BcbSgsClient,
    IndicatorDefinition,
)
from apps.market.services.quotes_client import (
    QUOTE_CATALOG,
    QUOTE_ORDER,
    MarketQuotesClient,
    QuoteAssetDefinition,
)

logger = logging.getLogger(__name__)

INDICATOR_CACHE_TTL = timedelta(hours=6)
QUOTE_CACHE_TTL = timedelta(minutes=10)
BCB_SOURCE_NAME = 'Banco Central · SGS'

PERIOD_MONTHS: dict[IndicatorPeriod, int] = {
    '3m': 3,
    '6m': 6,
    '1y': 12,
    '5y': 60,
}


def _subtract_months(reference: date, months: int) -> date:
    total_months = (reference.year * 12 + (reference.month - 1)) - months
    year, zero_based_month = divmod(total_months, 12)
    month = zero_based_month + 1
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, min(reference.day, last_day))


def _upsert_cache_entry(
    *,
    cache_key: str,
    category: str,
    payload_json: dict[str, Any],
    fetched_at: datetime,
    expires_at: datetime,
    source_url: str,
) -> MarketCacheEntry:
    defaults = {
        'category': category,
        'payload_json': payload_json,
        'fetched_at': fetched_at,
        'expires_at': expires_at,
        'source_url': source_url[:300],
    }
    try:
        with transaction.atomic():
            entry, _ = MarketCacheEntry.objects.update_or_create(
                cache_key=cache_key,
                defaults=defaults,
            )
            return entry
    except IntegrityError:
        MarketCacheEntry.objects.filter(cache_key=cache_key).update(**defaults)
        return MarketCacheEntry.objects.get(cache_key=cache_key)


def _compute_indicator_payload(
    definition: IndicatorDefinition,
    points: list[dict[str, Any]],
) -> dict[str, Any]:
    sorted_points = sorted(points, key=lambda item: item['date'])
    if not sorted_points:
        return {
            'latest_value': None,
            'latest_date': None,
            'previous_value': None,
            'period_start_value': None,
            'period_variation': None,
            'min_value': None,
            'max_value': None,
            'points': [],
        }

    latest_value = float(sorted_points[-1]['value'])
    latest_date = str(sorted_points[-1]['date'])
    previous_value = (
        float(sorted_points[-2]['value']) if len(sorted_points) >= 2 else None
    )
    period_start_value = float(sorted_points[0]['value'])

    period_variation: float | None
    if definition.variation_unit == 'p.p.':
        period_variation = round(latest_value - period_start_value, 4)
    elif period_start_value > 0:
        period_variation = round(
            ((latest_value - period_start_value) / period_start_value) * 100,
            2,
        )
    else:
        period_variation = None

    values = [float(item['value']) for item in sorted_points]
    return {
        'latest_value': latest_value,
        'latest_date': latest_date,
        'previous_value': previous_value,
        'period_start_value': period_start_value,
        'period_variation': period_variation,
        'min_value': min(values),
        'max_value': max(values),
        'points': [
            {'date': str(item['date']), 'value': float(item['value'])}
            for item in sorted_points
        ],
    }


def _build_indicator_detail_out(
    *,
    definition: IndicatorDefinition,
    period: IndicatorPeriod,
    payload: dict[str, Any],
    status: MarketStatus,
    stale: bool,
    source_url: str,
    fetched_at: datetime | None,
    error_message: str | None,
) -> IndicatorDetailOut:
    raw_points = payload.get('points') or []
    points = [
        IndicatorPointOut(date=str(item['date']), value=float(item['value']))
        for item in raw_points
    ]
    return IndicatorDetailOut(
        code=definition.code,
        name=definition.name,
        category=definition.category,
        unit=definition.unit,
        variation_unit=definition.variation_unit,
        description=definition.description,
        series_id=definition.series_id,
        period=period,
        status=status,
        stale=stale,
        latest_value=payload.get('latest_value'),
        latest_date=payload.get('latest_date'),
        previous_value=payload.get('previous_value'),
        period_start_value=payload.get('period_start_value'),
        period_variation=payload.get('period_variation'),
        min_value=payload.get('min_value'),
        max_value=payload.get('max_value'),
        points=points,
        source_name=BCB_SOURCE_NAME,
        source_url=source_url,
        fetched_at=fetched_at,
        error_message=error_message,
    )


def list_indicators_catalog(
    category: IndicatorCategoryFilter = 'all',
) -> IndicatorsCatalogOut:
    cached_entries = list(
        MarketCacheEntry.objects.filter(
            category=MarketCacheCategory.INDICATOR,
        ).order_by('-fetched_at')
    )
    latest_by_code: dict[str, MarketCacheEntry] = {}
    for entry in cached_entries:
        parts = entry.cache_key.split(':')
        if len(parts) != 3 or parts[0] != 'indicator':
            continue
        indicator_code = parts[1]
        if indicator_code not in latest_by_code:
            latest_by_code[indicator_code] = entry

    items: list[IndicatorCatalogItemOut] = []
    for definition in INDICATOR_CATALOG:
        if category != 'all' and definition.category != category:
            continue
        cached_entry = latest_by_code.get(definition.code)
        payload = cached_entry.payload_json if cached_entry else {}
        items.append(
            IndicatorCatalogItemOut(
                code=definition.code,
                name=definition.name,
                category=definition.category,
                unit=definition.unit,
                variation_unit=definition.variation_unit,
                description=definition.description,
                series_id=definition.series_id,
                cached_latest_value=payload.get('latest_value'),
                cached_latest_date=payload.get('latest_date'),
                cached_fetched_at=(
                    cached_entry.fetched_at if cached_entry else None
                ),
            )
        )

    return IndicatorsCatalogOut(items=items)


def get_indicator_detail(
    code: str,
    period: IndicatorPeriod = '1y',
    force_refresh: bool = False,
    client: BcbSgsClient | None = None,
) -> IndicatorDetailOut:
    normalized_code = code.strip().lower()
    definition = INDICATOR_BY_CODE.get(normalized_code)
    if definition is None:
        raise DomainError(
            detail=f"Indicador '{code}' não encontrado.",
            code='INDICATOR_NOT_FOUND',
            status_code=404,
        )

    cache_key = f'indicator:{definition.code}:{period}'
    now = timezone.now()
    existing_entry = MarketCacheEntry.objects.filter(
        cache_key=cache_key
    ).first()

    if (
        not force_refresh
        and existing_entry is not None
        and existing_entry.expires_at > now
    ):
        return _build_indicator_detail_out(
            definition=definition,
            period=period,
            payload=existing_entry.payload_json,
            status='ok',
            stale=False,
            source_url=existing_entry.source_url,
            fetched_at=existing_entry.fetched_at,
            error_message=None,
        )

    end_date = timezone.localdate()
    start_date = _subtract_months(end_date, PERIOD_MONTHS[period])
    bcb_client = client or BcbSgsClient()
    fallback_url = bcb_client.build_series_url(
        definition.series_id,
        start_date,
        end_date,
    )

    try:
        points, source_url = bcb_client.fetch_series(
            definition.series_id,
            start_date,
            end_date,
        )
    except Exception as exc:
        logger.warning(
            'Falha ao consultar indicador BCB %s (%s): %s',
            definition.code,
            period,
            exc,
        )
        if existing_entry is not None:
            return _build_indicator_detail_out(
                definition=definition,
                period=period,
                payload=existing_entry.payload_json,
                status='stale',
                stale=True,
                source_url=existing_entry.source_url or fallback_url,
                fetched_at=existing_entry.fetched_at,
                error_message=(
                    'Não foi possível atualizar agora. Exibindo últimos '
                    'dados em cache do Banco Central.'
                ),
            )
        return _build_indicator_detail_out(
            definition=definition,
            period=period,
            payload={'points': []},
            status='unavailable',
            stale=False,
            source_url=fallback_url,
            fetched_at=None,
            error_message=(
                'Serviço do Banco Central temporariamente indisponível. '
                'Tente novamente em instantes.'
            ),
        )

    payload = _compute_indicator_payload(definition, points)
    entry = _upsert_cache_entry(
        cache_key=cache_key,
        category=MarketCacheCategory.INDICATOR,
        payload_json=payload,
        fetched_at=now,
        expires_at=now + INDICATOR_CACHE_TTL,
        source_url=source_url,
    )
    return _build_indicator_detail_out(
        definition=definition,
        period=period,
        payload=entry.payload_json,
        status='ok',
        stale=False,
        source_url=entry.source_url,
        fetched_at=entry.fetched_at,
        error_message=None,
    )


def _build_quote_item_from_cache(
    *,
    asset: QuoteAssetDefinition,
    entry: MarketCacheEntry,
    status: MarketStatus,
    stale: bool,
    error_message: str | None,
) -> QuoteItemOut:
    payload = entry.payload_json or {}
    return QuoteItemOut(
        code=asset.code,
        name=asset.name,
        unit=asset.unit,
        price=payload.get('price'),
        change_percent=payload.get('change_percent'),
        status=status,
        stale=stale,
        source_name=str(payload.get('source_name') or asset.source_name),
        fetched_at=entry.fetched_at,
        error_message=error_message,
    )


def _resolve_single_quote(
    *,
    asset: QuoteAssetDefinition,
    existing_entry: MarketCacheEntry | None,
    now: datetime,
    force_refresh: bool,
    quotes_client: MarketQuotesClient,
) -> QuoteItemOut:
    cache_key = f'quote:{asset.code}'
    if (
        not force_refresh
        and existing_entry is not None
        and existing_entry.expires_at > now
    ):
        return _build_quote_item_from_cache(
            asset=asset,
            entry=existing_entry,
            status='ok',
            stale=False,
            error_message=None,
        )

    try:
        quote_data = quotes_client.fetch_quote(asset.code)
    except Exception as exc:
        logger.warning(
            'Falha isolada ao consultar cotação %s: %s',
            asset.code,
            exc,
        )
        if existing_entry is not None:
            return _build_quote_item_from_cache(
                asset=asset,
                entry=existing_entry,
                status='stale',
                stale=True,
                error_message=(
                    f'Não foi possível atualizar {asset.name} agora. '
                    'Exibindo último valor em cache.'
                ),
            )
        return QuoteItemOut(
            code=asset.code,
            name=asset.name,
            unit=asset.unit,
            price=None,
            change_percent=None,
            status='unavailable',
            stale=False,
            source_name=asset.source_name,
            fetched_at=None,
            error_message=(
                f'Cotação de {asset.name} temporariamente indisponível.'
            ),
        )

    payload = {
        'code': asset.code,
        'name': asset.name,
        'unit': asset.unit,
        'price': float(quote_data['price']),
        'change_percent': (
            float(quote_data['change_percent'])
            if quote_data.get('change_percent') is not None
            else None
        ),
        'source_name': str(quote_data.get('source_name') or asset.source_name),
    }
    entry = _upsert_cache_entry(
        cache_key=cache_key,
        category=MarketCacheCategory.QUOTE,
        payload_json=payload,
        fetched_at=now,
        expires_at=now + QUOTE_CACHE_TTL,
        source_url=str(quote_data.get('source_url') or ''),
    )
    return _build_quote_item_from_cache(
        asset=asset,
        entry=entry,
        status='ok',
        stale=False,
        error_message=None,
    )


def get_market_quotes(
    force_refresh: bool = False,
    client: MarketQuotesClient | None = None,
) -> MarketQuotesOut:
    now = timezone.now()
    quotes_client = client or MarketQuotesClient()
    cache_keys = [f'quote:{code}' for code in QUOTE_ORDER]
    existing_map = {
        entry.cache_key: entry
        for entry in MarketCacheEntry.objects.filter(cache_key__in=cache_keys)
    }

    items: list[QuoteItemOut] = []
    for code in QUOTE_ORDER:
        asset = QUOTE_CATALOG[code]
        item = _resolve_single_quote(
            asset=asset,
            existing_entry=existing_map.get(f'quote:{code}'),
            now=now,
            force_refresh=force_refresh,
            quotes_client=quotes_client,
        )
        items.append(item)

    fetched_timestamps = [
        item.fetched_at for item in items if item.fetched_at is not None
    ]
    updated_at = max(fetched_timestamps) if fetched_timestamps else None
    partial_failure = any(item.status != 'ok' for item in items)

    return MarketQuotesOut(
        items=items,
        updated_at=updated_at,
        partial_failure=partial_failure,
    )
