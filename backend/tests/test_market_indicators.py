from __future__ import annotations

import json
import urllib.error
import urllib.request
from datetime import date, timedelta
from typing import Any

import pytest
from apps.market.models import MarketCacheCategory, MarketCacheEntry
from apps.market.services import market_service
from apps.market.services.bcb_client import BcbSgsClient, BcbSgsError
from apps.market.services.quotes_client import (
    MarketQuoteError,
    MarketQuotesClient,
)
from django.contrib import admin
from django.test import Client
from django.utils import timezone


class _FakeHttpResponse:
    def __init__(self, payload: Any) -> None:
        if isinstance(payload, (dict, list)):
            self._body = json.dumps(payload).encode('utf-8')
        else:
            self._body = str(payload).encode('utf-8')

    def read(self) -> bytes:
        return self._body

    def __enter__(self) -> _FakeHttpResponse:
        return self

    def __exit__(self, exc_type, exc_val, exc_tb) -> bool:
        return False


@pytest.mark.django_db
def test_market_endpoints_require_authentication(
    anon_client: Client,
) -> None:
    paths = (
        '/api/v1/market/indicators',
        '/api/v1/market/indicators/selic',
        '/api/v1/market/quotes',
    )
    for path in paths:
        response = anon_client.get(path)
        assert response.status_code == 401, f'Esperado 401 em {path}'
        assert response.json()['code'] == 'UNAUTHORIZED'


@pytest.mark.django_db
def test_indicators_catalog_filters_and_404_without_external_calls(
    api_client: Client,
    monkeypatch: pytest.MonkeyPatch,
    django_assert_num_queries,
) -> None:
    def _forbid_network(*args, **kwargs):
        raise AssertionError('Catálogo não deve disparar chamadas HTTP!')

    monkeypatch.setattr(BcbSgsClient, 'fetch_series', _forbid_network)

    resp_all = api_client.get('/api/v1/market/indicators')
    assert resp_all.status_code == 200
    all_items = resp_all.json()['items']
    assert [item['code'] for item in all_items] == [
        'selic',
        'cdi',
        'ipca',
        'ipca_12m',
        'igpm',
        'ptax_usd',
        'ptax_eur',
    ]
    assert all(item['cached_latest_value'] is None for item in all_items)
    assert all(item['cached_latest_date'] is None for item in all_items)
    assert all(item['cached_fetched_at'] is None for item in all_items)

    resp_juros = api_client.get('/api/v1/market/indicators?category=juros')
    assert resp_juros.status_code == 200
    assert [i['code'] for i in resp_juros.json()['items']] == ['selic', 'cdi']

    resp_inf = api_client.get('/api/v1/market/indicators?category=inflacao')
    assert resp_inf.status_code == 200
    assert [i['code'] for i in resp_inf.json()['items']] == [
        'ipca',
        'ipca_12m',
        'igpm',
    ]

    resp_cambio = api_client.get('/api/v1/market/indicators?category=cambio')
    assert resp_cambio.status_code == 200
    assert [i['code'] for i in resp_cambio.json()['items']] == [
        'ptax_usd',
        'ptax_eur',
    ]

    with django_assert_num_queries(1):
        catalog = market_service.list_indicators_catalog(category='all')
    assert len(catalog.items) == 7

    resp_not_found = api_client.get('/api/v1/market/indicators/inexistente')
    assert resp_not_found.status_code == 404
    assert resp_not_found.json()['code'] == 'INDICATOR_NOT_FOUND'


@pytest.mark.django_db
def test_indicator_detail_cache_hit_stale_fallback_and_cold_failure(
    api_client: Client,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[tuple[int, date, date]] = []
    should_fail = False

    def _fake_fetch_series(
        self: BcbSgsClient,
        series_id: int,
        start_date: date,
        end_date: date,
    ) -> tuple[list[dict[str, Any]], str]:
        calls.append((series_id, start_date, end_date))
        if should_fail:
            raise TimeoutError('BCB SGS timeout simulado')
        url = self.build_series_url(series_id, start_date, end_date)
        return (
            [
                {'date': '2025-01-02', 'value': 12.25},
                {'date': '2025-06-02', 'value': 14.75},
                {'date': '2025-12-01', 'value': 15.0},
            ],
            url,
        )

    monkeypatch.setattr(BcbSgsClient, 'fetch_series', _fake_fetch_series)

    # 1a chamada busca via client e popula cache
    first = api_client.get('/api/v1/market/indicators/selic?period=1y')
    assert first.status_code == 200
    first_data = first.json()
    assert len(calls) == 1
    assert calls[0][0] == 432
    assert first_data['code'] == 'selic'
    assert first_data['series_id'] == 432
    assert first_data['period'] == '1y'
    assert first_data['status'] == 'ok'
    assert first_data['stale'] is False
    assert first_data['latest_value'] == 15.0
    assert first_data['latest_date'] == '2025-12-01'
    assert first_data['previous_value'] == 14.75
    assert first_data['period_start_value'] == 12.25
    assert first_data['period_variation'] == 2.75
    assert first_data['min_value'] == 12.25
    assert first_data['max_value'] == 15.0
    assert len(first_data['points']) == 3
    assert first_data['source_name'] == 'Banco Central · SGS'
    assert 'bcdata.sgs.432' in first_data['source_url']
    assert first_data['fetched_at'] is not None
    assert first_data['error_message'] is None

    # 2a chamada usa cache (0 novas chamadas ao client)
    second = api_client.get('/api/v1/market/indicators/selic?period=1y')
    assert second.status_code == 200
    assert len(calls) == 1
    assert second.json()['status'] == 'ok'
    assert second.json()['latest_value'] == 15.0

    # Catálogo reflete último valor em cache sem disparar HTTP
    catalog_resp = api_client.get('/api/v1/market/indicators?category=juros')
    assert catalog_resp.status_code == 200
    assert len(calls) == 1
    selic_item = next(
        item
        for item in catalog_resp.json()['items']
        if item['code'] == 'selic'
    )
    assert selic_item['cached_latest_value'] == 15.0
    assert selic_item['cached_latest_date'] == '2025-12-01'
    assert selic_item['cached_fetched_at'] is not None

    # force_refresh=true com timeout do BCB cai graciosamente para stale
    should_fail = True
    stale_resp = api_client.get(
        '/api/v1/market/indicators/selic?period=1y&force_refresh=true'
    )
    assert stale_resp.status_code == 200
    assert len(calls) == 2
    stale_data = stale_resp.json()
    assert stale_data['status'] == 'stale'
    assert stale_data['stale'] is True
    assert stale_data['latest_value'] == 15.0
    assert len(stale_data['points']) == 3
    assert stale_data['error_message']

    # Falha a frio (sem cache) retorna 200 com status='unavailable'
    cold_resp = api_client.get('/api/v1/market/indicators/ipca?period=6m')
    assert cold_resp.status_code == 200
    assert len(calls) == 3
    cold_data = cold_resp.json()
    assert cold_data['code'] == 'ipca'
    assert cold_data['status'] == 'unavailable'
    assert cold_data['stale'] is False
    assert cold_data['latest_value'] is None
    assert cold_data['latest_date'] is None
    assert cold_data['points'] == []
    assert cold_data['fetched_at'] is None
    assert cold_data['error_message']


@pytest.mark.django_db
def test_indicator_percentage_variation_and_expired_cache_refresh(
    api_client: Client,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def _fake_fetch_series(
        self: BcbSgsClient,
        series_id: int,
        start_date: date,
        end_date: date,
    ) -> tuple[list[dict[str, Any]], str]:
        url = self.build_series_url(series_id, start_date, end_date)
        return (
            [
                {'date': '2025-01-02', 'value': 5.0},
                {'date': '2025-12-01', 'value': 5.5},
            ],
            url,
        )

    monkeypatch.setattr(BcbSgsClient, 'fetch_series', _fake_fetch_series)

    resp = api_client.get('/api/v1/market/indicators/ptax_usd?period=1y')
    assert resp.status_code == 200
    data = resp.json()
    assert data['variation_unit'] == '%'
    assert data['period_variation'] == 10.0

    # Expira o cache manualmente e simula erro na renovação -> stale
    entry = MarketCacheEntry.objects.get(cache_key='indicator:ptax_usd:1y')
    entry.expires_at = timezone.now() - timedelta(minutes=1)
    entry.save(update_fields=['expires_at'])

    def _fail_fetch(*args, **kwargs):
        raise BcbSgsError('Erro BCB')

    monkeypatch.setattr(BcbSgsClient, 'fetch_series', _fail_fetch)

    stale_resp = api_client.get('/api/v1/market/indicators/ptax_usd?period=1y')
    assert stale_resp.status_code == 200
    stale_data = stale_resp.json()
    assert stale_data['status'] == 'stale'
    assert stale_data['stale'] is True
    assert stale_data['latest_value'] == 5.5


@pytest.mark.django_db
def test_quotes_asset_isolation_cold_and_stale_fallback(
    api_client: Client,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[str] = []
    failing_codes: set[str] = {'IBOV'}
    price_map: dict[str, tuple[float, float]] = {
        'USD': (5.82, 0.35),
        'EUR': (6.15, -0.22),
        'BTC': (565000.0, 2.41),
        'IBOV': (128540.25, 1.05),
    }

    def _fake_fetch_quote(
        self: MarketQuotesClient,
        code: str,
    ) -> dict[str, Any]:
        calls.append(code)
        if code in failing_codes:
            raise TimeoutError(f'Timeout simulado para {code}')
        price, change_pct = price_map[code]
        return {
            'code': code,
            'price': price,
            'change_percent': change_pct,
            'source_name': 'Yahoo Finance' if code == 'IBOV' else 'AwesomeAPI',
            'source_url': f'https://mock.local/{code}',
        }

    monkeypatch.setattr(MarketQuotesClient, 'fetch_quote', _fake_fetch_quote)

    # 1. Falha a frio no IBOV: USD, EUR e BTC retornam ok; IBOV unavailable
    resp1 = api_client.get('/api/v1/market/quotes')
    assert resp1.status_code == 200
    body1 = resp1.json()
    assert body1['partial_failure'] is True
    assert body1['updated_at'] is not None
    assert [item['code'] for item in body1['items']] == [
        'USD',
        'EUR',
        'BTC',
        'IBOV',
    ]
    by_code1 = {item['code']: item for item in body1['items']}
    assert by_code1['USD']['status'] == 'ok'
    assert by_code1['USD']['price'] == 5.82
    assert by_code1['USD']['change_percent'] == 0.35
    assert by_code1['EUR']['status'] == 'ok'
    assert by_code1['EUR']['price'] == 6.15
    assert by_code1['BTC']['status'] == 'ok'
    assert by_code1['BTC']['price'] == 565000.0
    assert by_code1['IBOV']['status'] == 'unavailable'
    assert by_code1['IBOV']['stale'] is False
    assert by_code1['IBOV']['price'] is None
    assert by_code1['IBOV']['fetched_at'] is None
    assert by_code1['IBOV']['error_message']
    assert set(
        MarketCacheEntry.objects.filter(
            category=MarketCacheCategory.QUOTE
        ).values_list('cache_key', flat=True)
    ) == {'quote:USD', 'quote:EUR', 'quote:BTC'}

    # 2. IBOV volta a responder; USD/EUR/BTC vêm do cache (só IBOV consulta)
    calls.clear()
    failing_codes.clear()
    resp2 = api_client.get('/api/v1/market/quotes')
    assert resp2.status_code == 200
    body2 = resp2.json()
    assert calls == ['IBOV']
    assert body2['partial_failure'] is False
    by_code2 = {item['code']: item for item in body2['items']}
    assert by_code2['IBOV']['status'] == 'ok'
    assert by_code2['IBOV']['price'] == 128540.25
    assert by_code2['IBOV']['change_percent'] == 1.05

    # 3. Cache hit completo dentro do TTL de 10 min -> 0 chamadas externas
    calls.clear()
    resp3 = api_client.get('/api/v1/market/quotes')
    assert resp3.status_code == 200
    assert calls == []
    assert resp3.json()['partial_failure'] is False

    # 4. force_refresh=true com IBOV falhando -> USD/EUR/BTC atualizam e
    #    IBOV cai graciosamente para status='stale' mantendo último cache
    calls.clear()
    failing_codes.add('IBOV')
    price_map['USD'] = (5.91, 1.55)
    price_map['EUR'] = (6.24, 1.46)
    price_map['BTC'] = (572000.0, 1.24)
    resp4 = api_client.get('/api/v1/market/quotes?force_refresh=true')
    assert resp4.status_code == 200
    assert calls == ['USD', 'EUR', 'BTC', 'IBOV']
    body4 = resp4.json()
    assert body4['partial_failure'] is True
    by_code4 = {item['code']: item for item in body4['items']}
    assert by_code4['USD']['status'] == 'ok'
    assert by_code4['USD']['price'] == 5.91
    assert by_code4['EUR']['status'] == 'ok'
    assert by_code4['EUR']['price'] == 6.24
    assert by_code4['BTC']['status'] == 'ok'
    assert by_code4['BTC']['price'] == 572000.0
    assert by_code4['IBOV']['status'] == 'stale'
    assert by_code4['IBOV']['stale'] is True
    assert by_code4['IBOV']['price'] == 128540.25
    assert by_code4['IBOV']['fetched_at'] is not None
    assert by_code4['IBOV']['error_message']


@pytest.mark.django_db
def test_quotes_total_cold_failure_returns_200_with_all_unavailable(
    api_client: Client,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def _always_fail(self: MarketQuotesClient, code: str) -> dict[str, Any]:
        raise MarketQuoteError(f'Erro simulado em {code}')

    monkeypatch.setattr(MarketQuotesClient, 'fetch_quote', _always_fail)

    resp = api_client.get('/api/v1/market/quotes')
    assert resp.status_code == 200
    data = resp.json()
    assert data['partial_failure'] is True
    assert data['updated_at'] is None
    assert len(data['items']) == 4
    assert all(item['status'] == 'unavailable' for item in data['items'])
    assert all(item['price'] is None for item in data['items'])


def test_bcb_client_parses_series_and_handles_errors(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = BcbSgsClient(timeout_seconds=4.0)
    assert hasattr(client, '_BcbSgsClient__base_url')

    captured: dict[str, Any] = {}

    def _fake_urlopen(req: urllib.request.Request, timeout: float):
        captured['url'] = req.full_url
        captured['headers'] = dict(req.header_items())
        captured['timeout'] = timeout
        return _FakeHttpResponse(
            [
                {'data': '02/01/2025', 'valor': '12.25'},
                {'data': '01/12/2024', 'valor': '11,25'},
                {'data': 'invalid', 'valor': 'abc'},
            ]
        )

    monkeypatch.setattr(urllib.request, 'urlopen', _fake_urlopen)

    points, url = client.fetch_series(
        432,
        date(2024, 12, 1),
        date(2025, 1, 2),
    )
    assert 'bcdata.sgs.432/dados' in url
    assert 'dataInicial=01/12/2024' in url
    assert 'dataFinal=02/01/2025' in url
    assert captured['timeout'] == 4.0
    assert captured['headers']['User-agent'] == 'MinhasFinancasCloud/1.0'
    assert points == [
        {'date': '2024-12-01', 'value': 11.25},
        {'date': '2025-01-02', 'value': 12.25},
    ]

    def _raise_url_error(req, timeout):
        raise urllib.error.URLError('network down')

    monkeypatch.setattr(urllib.request, 'urlopen', _raise_url_error)
    with pytest.raises(BcbSgsError):
        client.fetch_series(432, date(2025, 1, 1), date(2025, 1, 2))

    monkeypatch.setattr(
        urllib.request,
        'urlopen',
        lambda req, timeout: _FakeHttpResponse({'erro': 'indisponivel'}),
    )
    with pytest.raises(BcbSgsError):
        client.fetch_series(432, date(2025, 1, 1), date(2025, 1, 2))


def test_quotes_client_parses_awesome_and_yahoo_isolated(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = MarketQuotesClient(timeout_seconds=3.5)
    assert hasattr(client, '_MarketQuotesClient__awesome_base_url')
    assert hasattr(client, '_MarketQuotesClient__yahoo_base_url')

    requested_urls: list[str] = []

    def _fake_urlopen(req: urllib.request.Request, timeout: float):
        requested_urls.append(req.full_url)
        assert timeout == 3.5
        if req.full_url.endswith('/USD-BRL'):
            return _FakeHttpResponse(
                {'USDBRL': {'bid': '5.8150', 'pctChange': '0.42'}}
            )
        if '%5EBVSP' in req.full_url:
            return _FakeHttpResponse(
                {
                    'chart': {
                        'result': [
                            {
                                'meta': {
                                    'regularMarketPrice': 130000.0,
                                    'chartPreviousClose': 128000.0,
                                },
                                'indicators': {
                                    'quote': [{'close': [127000.0, 128000.0]}]
                                },
                            }
                        ]
                    }
                }
            )
        raise AssertionError(f'URL inesperada: {req.full_url}')

    monkeypatch.setattr(urllib.request, 'urlopen', _fake_urlopen)

    usd = client.fetch_quote('USD')
    assert usd['code'] == 'USD'
    assert usd['price'] == 5.815
    assert usd['change_percent'] == 0.42
    assert usd['source_name'] == 'AwesomeAPI'

    ibov = client.fetch_quote('IBOV')
    assert ibov['code'] == 'IBOV'
    assert ibov['price'] == 130000.0
    assert ibov['change_percent'] == 1.56
    assert ibov['source_name'] == 'Yahoo Finance'
    assert len(requested_urls) == 2

    # Fallback para penúltimo close quando chartPreviousClose estiver ausente
    monkeypatch.setattr(
        urllib.request,
        'urlopen',
        lambda req, timeout: _FakeHttpResponse(
            {
                'chart': {
                    'result': [
                        {
                            'meta': {'regularMarketPrice': 110000.0},
                            'indicators': {
                                'quote': [
                                    {'close': [95000.0, 100000.0, 110000.0]}
                                ]
                            },
                        }
                    ]
                }
            }
        ),
    )
    ibov_fallback = client.fetch_quote('IBOV')
    assert ibov_fallback['price'] == 110000.0
    assert ibov_fallback['change_percent'] == 10.0

    with pytest.raises(ValueError):
        client.fetch_quote('UNKNOWN')


def test_quotes_client_sends_awesomeapi_key_header_only_to_awesomeapi(
    settings,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    settings.AWESOMEAPI_API_KEY = 'secret-test-key'
    client = MarketQuotesClient(timeout_seconds=3.0)

    captured_requests: list[tuple[str, dict[str, str]]] = []
    awesome_payloads = {
        '/USD-BRL': {'USDBRL': {'bid': '5.80', 'pctChange': '0.15'}},
        '/EUR-BRL': {'EURBRL': {'bid': '6.20', 'pctChange': '-0.10'}},
        '/BTC-BRL': {'BTCBRL': {'bid': '550000.00', 'pctChange': '1.25'}},
    }

    def _fake_urlopen(req: urllib.request.Request, timeout: float):
        lowered_headers = {k.lower(): v for k, v in req.header_items()}
        captured_requests.append((req.full_url, lowered_headers))
        for suffix, payload in awesome_payloads.items():
            if req.full_url.endswith(suffix):
                return _FakeHttpResponse(payload)
        if '%5EBVSP' in req.full_url:
            return _FakeHttpResponse(
                {
                    'chart': {
                        'result': [
                            {
                                'meta': {
                                    'regularMarketPrice': 129500.0,
                                    'chartPreviousClose': 128000.0,
                                },
                                'indicators': {
                                    'quote': [{'close': [128000.0, 129500.0]}]
                                },
                            }
                        ]
                    }
                }
            )
        raise AssertionError(f'URL inesperada: {req.full_url}')

    monkeypatch.setattr(urllib.request, 'urlopen', _fake_urlopen)

    for code in ('USD', 'EUR', 'BTC'):
        quote = client.fetch_quote(code)
        assert quote['code'] == code

    ibov = client.fetch_quote('IBOV')
    assert ibov['code'] == 'IBOV'
    assert len(captured_requests) == 4

    for url, headers in captured_requests[:3]:
        assert headers.get('x-api-key') == 'secret-test-key'
        assert 'secret-test-key' not in url
        assert 'token=' not in url
        assert '?' not in url

    ibov_url, ibov_headers = captured_requests[3]
    assert 'x-api-key' not in ibov_headers
    assert 'secret-test-key' not in ibov_url


def test_quotes_client_omits_api_key_header_when_setting_is_empty(
    settings,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    settings.AWESOMEAPI_API_KEY = ''
    client = MarketQuotesClient(timeout_seconds=3.0)

    captured: dict[str, Any] = {}

    def _fake_urlopen(req: urllib.request.Request, timeout: float):
        captured['url'] = req.full_url
        captured['headers'] = {k.lower(): v for k, v in req.header_items()}
        return _FakeHttpResponse(
            {'USDBRL': {'bid': '5.75', 'pctChange': '0.10'}}
        )

    monkeypatch.setattr(urllib.request, 'urlopen', _fake_urlopen)

    usd = client.fetch_quote('USD')
    assert usd['code'] == 'USD'
    assert usd['price'] == 5.75
    assert 'x-api-key' not in captured['headers']
    assert 'token=' not in captured['url']


@pytest.mark.django_db
def test_market_cache_entry_model_str_and_admin_registration() -> None:
    now = timezone.now()
    entry = MarketCacheEntry.objects.create(
        cache_key='quote:USD',
        category=MarketCacheCategory.QUOTE,
        payload_json={'price': 5.8},
        fetched_at=now,
        expires_at=now + timedelta(minutes=10),
        source_url='https://economia.awesomeapi.com.br/json/last/USD-BRL',
    )
    assert str(entry) == 'quote:USD (quote)'
    assert MarketCacheEntry in admin.site._registry
