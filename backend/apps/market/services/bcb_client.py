import json
import logging
import socket
import urllib.error
import urllib.request
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any

from apps.market.schemas import IndicatorCategory

logger = logging.getLogger(__name__)


class BcbSgsError(Exception):
    """Erro ao consultar ou interpretar série do Banco Central (SGS)."""


@dataclass(frozen=True)
class IndicatorDefinition:
    code: str
    name: str
    series_id: int
    category: IndicatorCategory
    unit: str
    variation_unit: str
    description: str


INDICATOR_CATALOG: tuple[IndicatorDefinition, ...] = (
    IndicatorDefinition(
        code='selic',
        name='Selic Meta',
        series_id=432,
        category='juros',
        unit='% a.a.',
        variation_unit='p.p.',
        description=('Taxa básica de juros definida pelo Copom (meta anual).'),
    ),
    IndicatorDefinition(
        code='cdi',
        name='CDI Mensal',
        series_id=4391,
        category='juros',
        unit='% a.m.',
        variation_unit='p.p.',
        description=(
            'Taxa mensal acumulada dos Certificados de Depósito Interbancário.'
        ),
    ),
    IndicatorDefinition(
        code='ipca',
        name='IPCA Mensal',
        series_id=433,
        category='inflacao',
        unit='% a.m.',
        variation_unit='p.p.',
        description=(
            'Índice Nacional de Preços ao Consumidor Amplo (variação mensal).'
        ),
    ),
    IndicatorDefinition(
        code='ipca_12m',
        name='IPCA Acumulado 12m',
        series_id=13522,
        category='inflacao',
        unit='% 12m',
        variation_unit='p.p.',
        description=(
            'Inflação oficial (IPCA) acumulada nos últimos 12 meses.'
        ),
    ),
    IndicatorDefinition(
        code='igpm',
        name='IGP-M Mensal',
        series_id=189,
        category='inflacao',
        unit='% a.m.',
        variation_unit='p.p.',
        description=(
            'Índice Geral de Preços do Mercado (variação mensal FGV).'
        ),
    ),
    IndicatorDefinition(
        code='ptax_usd',
        name='Dólar PTAX (Venda)',
        series_id=1,
        category='cambio',
        unit='R$',
        variation_unit='%',
        description=(
            'Taxa de câmbio oficial de venda do Dólar americano (PTAX/BCB).'
        ),
    ),
    IndicatorDefinition(
        code='ptax_eur',
        name='Euro PTAX (Venda)',
        series_id=21619,
        category='cambio',
        unit='R$',
        variation_unit='%',
        description=('Taxa de câmbio oficial de venda do Euro (PTAX/BCB).'),
    ),
)

INDICATOR_BY_CODE: dict[str, IndicatorDefinition] = {
    item.code: item for item in INDICATOR_CATALOG
}


class BcbSgsClient:
    """Client OOP para consulta de séries temporais no BCB SGS (ADR-006)."""

    def __init__(
        self,
        base_url: str | None = None,
        timeout_seconds: float = 8.0,
    ) -> None:
        default_url = 'https://api.bcb.gov.br/dados/serie/bcdata.sgs'
        self.__base_url = (base_url or default_url).rstrip('/')
        self.__timeout_seconds = timeout_seconds
        self.__headers = {
            'User-Agent': 'MinhasFinancasCloud/1.0',
            'Accept': 'application/json',
        }

    def build_series_url(
        self,
        series_id: int,
        start_date: date,
        end_date: date,
    ) -> str:
        start_str = start_date.strftime('%d/%m/%Y')
        end_str = end_date.strftime('%d/%m/%Y')
        return (
            f'{self.__base_url}.{series_id}/dados'
            f'?formato=json&dataInicial={start_str}&dataFinal={end_str}'
        )

    def fetch_series(
        self,
        series_id: int,
        start_date: date,
        end_date: date,
    ) -> tuple[list[dict[str, Any]], str]:
        url = self.build_series_url(series_id, start_date, end_date)
        request = urllib.request.Request(
            url,
            headers=self.__headers,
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
                'Erro de rede ao consultar BCB SGS série %s: %s',
                series_id,
                exc,
            )
            raise BcbSgsError(
                f'Falha de rede ao consultar série BCB {series_id}.'
            ) from exc

        try:
            raw_data = json.loads(raw_body)
        except json.JSONDecodeError as exc:
            logger.warning(
                'Resposta JSON inválida do BCB SGS série %s: %s',
                series_id,
                exc,
            )
            raise BcbSgsError(
                f'Resposta JSON inválida da série BCB {series_id}.'
            ) from exc

        if not isinstance(raw_data, list):
            logger.warning(
                'Formato inesperado do BCB SGS série %s: %s',
                series_id,
                type(raw_data).__name__,
            )
            raise BcbSgsError(
                f'Formato inesperado na resposta da série BCB {series_id}.'
            )

        points: list[dict[str, Any]] = []
        for row in raw_data:
            if not isinstance(row, dict):
                continue
            raw_date = row.get('data')
            raw_value = row.get('valor')
            if not raw_date or raw_value in (None, ''):
                continue
            try:
                parsed_date = (
                    datetime.strptime(str(raw_date).strip(), '%d/%m/%Y')
                    .date()
                    .isoformat()
                )
                parsed_value = float(str(raw_value).strip().replace(',', '.'))
            except (ValueError, TypeError):
                continue
            points.append({'date': parsed_date, 'value': parsed_value})

        points.sort(key=lambda item: item['date'])
        return points, url
