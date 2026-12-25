import json
import logging
import socket
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Any

from django.conf import settings

logger = logging.getLogger(__name__)


class MarketQuoteError(Exception):
    """Erro ao consultar ou interpretar cotação de um ativo de mercado."""


@dataclass(frozen=True)
class QuoteAssetDefinition:
    code: str
    name: str
    unit: str
    provider: str
    source_name: str
    symbol_or_pair: str
    response_key: str = ''


QUOTE_ORDER: tuple[str, ...] = ('USD', 'EUR', 'BTC', 'IBOV')

QUOTE_CATALOG: dict[str, QuoteAssetDefinition] = {
    'USD': QuoteAssetDefinition(
        code='USD',
        name='Dólar comercial',
        unit='R$',
        provider='awesomeapi',
        source_name='AwesomeAPI',
        symbol_or_pair='USD-BRL',
        response_key='USDBRL',
    ),
    'EUR': QuoteAssetDefinition(
        code='EUR',
        name='Euro comercial',
        unit='R$',
        provider='awesomeapi',
        source_name='AwesomeAPI',
        symbol_or_pair='EUR-BRL',
        response_key='EURBRL',
    ),
    'BTC': QuoteAssetDefinition(
        code='BTC',
        name='Bitcoin',
        unit='R$',
        provider='awesomeapi',
        source_name='AwesomeAPI',
        symbol_or_pair='BTC-BRL',
        response_key='BTCBRL',
    ),
    'IBOV': QuoteAssetDefinition(
        code='IBOV',
        name='Ibovespa',
        unit='pts',
        provider='yahoo',
        source_name='Yahoo Finance',
        symbol_or_pair='%5EBVSP',
    ),
}


class MarketQuotesClient:
    """Client OOP com consulta isolada por ativo (ADR-006 / Ajuste #4)."""

    def __init__(
        self,
        awesome_base_url: str | None = None,
        yahoo_base_url: str | None = None,
        timeout_seconds: float = 5.0,
        awesome_api_key: str | None = None,
    ) -> None:
        default_awesome = 'https://economia.awesomeapi.com.br/json/last'
        default_yahoo = 'https://query1.finance.yahoo.com/v8/finance/chart'
        self.__awesome_base_url = (awesome_base_url or default_awesome).rstrip(
            '/'
        )
        self.__yahoo_base_url = (yahoo_base_url or default_yahoo).rstrip('/')
        self.__timeout_seconds = timeout_seconds
        resolved = (
            getattr(settings, 'AWESOMEAPI_API_KEY', '')
            if awesome_api_key is None
            else awesome_api_key
        )
        self.__awesome_api_key = (resolved or '').strip()
        self.__headers = {
            'User-Agent': 'MinhasFinancasCloud/1.0',
            'Accept': 'application/json',
        }

    def __fetch_json(
        self,
        url: str,
        asset_code: str,
        extra_headers: dict[str, str] | None = None,
    ) -> Any:
        headers = (
            {**self.__headers, **extra_headers}
            if extra_headers
            else dict(self.__headers)
        )
        request = urllib.request.Request(
            url,
            headers=headers,
            method='GET',
        )
        try:
            with urllib.request.urlopen(
                request,
                timeout=self.__timeout_seconds,
            ) as response:
                raw_body = response.read().decode('utf-8')
        except (
            urllib.error.HTTPError,
            urllib.error.URLError,
            TimeoutError,
            socket.timeout,
            OSError,
        ) as exc:
            logger.warning(
                'Erro de rede ao consultar cotação %s (%s): %s',
                asset_code,
                url,
                exc,
            )
            raise MarketQuoteError(
                f'Falha de rede ao consultar cotação {asset_code}.'
            ) from exc

        try:
            return json.loads(raw_body)
        except json.JSONDecodeError as exc:
            logger.warning(
                'JSON inválido na cotação %s (%s): %s',
                asset_code,
                url,
                exc,
            )
            raise MarketQuoteError(
                f'Resposta JSON inválida na cotação {asset_code}.'
            ) from exc

    def __fetch_awesome_quote(
        self,
        asset: QuoteAssetDefinition,
    ) -> dict[str, Any]:
        url = f'{self.__awesome_base_url}/{asset.symbol_or_pair}'
        extra_headers = (
            {'x-api-key': self.__awesome_api_key}
            if self.__awesome_api_key
            else None
        )
        payload = self.__fetch_json(
            url,
            asset.code,
            extra_headers=extra_headers,
        )
        if not isinstance(payload, dict):
            raise MarketQuoteError(
                f'Resposta inesperada da AwesomeAPI para {asset.code}.'
            )

        item = payload.get(asset.response_key)
        if not isinstance(item, dict) or item.get('bid') in (None, ''):
            raise MarketQuoteError(
                f'Campo bid ausente na resposta AwesomeAPI para {asset.code}.'
            )

        try:
            price = float(str(item['bid']).strip().replace(',', '.'))
            raw_pct = item.get('pctChange')
            change_percent = (
                round(float(str(raw_pct).strip().replace(',', '.')), 2)
                if raw_pct not in (None, '')
                else None
            )
        except (ValueError, TypeError) as exc:
            raise MarketQuoteError(
                f'Valores numéricos inválidos para {asset.code}.'
            ) from exc

        return {
            'code': asset.code,
            'name': asset.name,
            'unit': asset.unit,
            'price': price,
            'change_percent': change_percent,
            'source_name': asset.source_name,
            'source_url': url,
        }

    def __fetch_yahoo_quote(
        self,
        asset: QuoteAssetDefinition,
    ) -> dict[str, Any]:
        url = (
            f'{self.__yahoo_base_url}/{asset.symbol_or_pair}'
            '?range=5d&interval=1d'
        )
        payload = self.__fetch_json(url, asset.code)
        if not isinstance(payload, dict):
            raise MarketQuoteError(
                f'Resposta inesperada do Yahoo Finance para {asset.code}.'
            )

        chart = payload.get('chart') or {}
        results = chart.get('result') or []
        if not isinstance(results, list) or not results:
            raise MarketQuoteError(
                f'Resultado vazio no Yahoo Finance para {asset.code}.'
            )

        first_result = results[0] if isinstance(results[0], dict) else {}
        meta = first_result.get('meta') or {}
        indicators = first_result.get('indicators') or {}
        quote_entries = indicators.get('quote') or []
        raw_closes = (
            quote_entries[0].get('close')
            if quote_entries and isinstance(quote_entries[0], dict)
            else []
        )
        closes = [
            float(value) for value in (raw_closes or []) if value is not None
        ]

        raw_price = meta.get('regularMarketPrice')
        if raw_price is None:
            if not closes:
                raise MarketQuoteError(
                    f'Preço indisponível no Yahoo Finance para {asset.code}.'
                )
            price = closes[-1]
        else:
            try:
                price = float(raw_price)
            except (ValueError, TypeError) as exc:
                raise MarketQuoteError(
                    f'Preço inválido no Yahoo Finance para {asset.code}.'
                ) from exc

        prev_close = meta.get('chartPreviousClose')
        if prev_close is None and len(closes) >= 2:
            prev_close = closes[-2]

        change_percent: float | None = None
        if prev_close is not None:
            try:
                prev_val = float(prev_close)
                if prev_val > 0:
                    change_percent = round(
                        ((price - prev_val) / prev_val) * 100,
                        2,
                    )
            except (ValueError, TypeError):
                change_percent = None

        return {
            'code': asset.code,
            'name': asset.name,
            'unit': asset.unit,
            'price': price,
            'change_percent': change_percent,
            'source_name': asset.source_name,
            'source_url': url,
        }

    def fetch_quote(self, code: str) -> dict[str, Any]:
        normalized = code.strip().upper()
        asset = QUOTE_CATALOG.get(normalized)
        if asset is None:
            raise ValueError(f'Ativo de cotação desconhecido: {code}')

        if asset.provider == 'awesomeapi':
            return self.__fetch_awesome_quote(asset)
        if asset.provider == 'yahoo':
            return self.__fetch_yahoo_quote(asset)
        raise MarketQuoteError(
            f'Provedor não suportado para {asset.code}: {asset.provider}'
        )
