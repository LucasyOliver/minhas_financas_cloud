from __future__ import annotations

import sys
import time
from io import StringIO
from pathlib import Path
from urllib.request import Request, urlopen

import pytest
from apps.accounts.models import Account
from apps.budgets.models import Budget, BudgetScope
from apps.cards.models import CardInvoice, CreditCard
from apps.categories.models import Tag
from apps.profiles.models import Profile
from apps.transactions.models import (
    Transaction,
    TransactionTag,
    TransactionType,
)
from django.core.management import call_command
from django.db import connection
from django.test import Client
from django.test.utils import CaptureQueriesContext

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


EXPECTED_OPENAPI_PATHS = (
    '/api/v1/profiles',
    '/api/v1/accounts',
    '/api/v1/categories',
    '/api/v1/tags',
    '/api/v1/transactions',
    '/api/v1/cards',
    '/api/v1/budgets',
    '/api/v1/dashboard',
    '/api/v1/analytics/overview',
    '/api/v1/reports/query',
    '/api/v1/reports/saved-filters',
)


@pytest.mark.django_db
def test_openapi_schema_and_health_e2e(api_client: Client) -> None:
    health_resp = api_client.get('/api/v1/health')
    assert health_resp.status_code == 200
    health_data = health_resp.json()
    assert health_data['status'] == 'ok'
    assert health_data['foreign_keys'] is True
    assert health_data['app_version']

    schema_resp = api_client.get('/api/v1/openapi.json')
    assert schema_resp.status_code == 200
    schema = schema_resp.json()
    paths = schema.get('paths', {})
    assert isinstance(paths, dict)

    for expected_path in EXPECTED_OPENAPI_PATHS:
        assert expected_path in paths, (
            f'Rota esperada ausente no OpenAPI: {expected_path}'
        )


@pytest.mark.django_db
def test_spa_fallback_api_404_json_and_503_without_dist(
    api_client: Client,
    settings,
    tmp_path: Path,
) -> None:
    dist_dir = tmp_path / 'dist'
    dist_dir.mkdir(parents=True, exist_ok=True)
    html_marker = (
        '<!doctype html><html><body>Minhas Finanças SPA</body></html>'
    )
    (dist_dir / 'index.html').write_text(html_marker, encoding='utf-8')
    settings.FRONTEND_DIST_DIR = dist_dir

    for route in ('/', '/accounts', '/cards', '/budgets', '/reports/detail'):
        resp = api_client.get(route)
        assert resp.status_code == 200, f'Falha no SPA fallback para {route}'
        assert 'text/html' in resp['Content-Type'].lower()
        assert html_marker in resp.content.decode('utf-8')

    not_found_resp = api_client.get('/api/v1/rota-que-nao-existe')
    assert not_found_resp.status_code == 404
    assert 'application/json' in not_found_resp['Content-Type'].lower()
    not_found_payload = not_found_resp.json()
    assert not_found_payload['code'] == 'NOT_FOUND'

    empty_dist = tmp_path / 'empty_dist'
    empty_dist.mkdir(parents=True, exist_ok=True)
    settings.FRONTEND_DIST_DIR = empty_dist

    missing_resp = api_client.get('/')
    assert missing_resp.status_code == 503
    missing_body = missing_resp.content.decode('utf-8')
    assert 'npm --prefix frontend run build' in missing_body


@pytest.mark.django_db
def test_pwa_assets_serving_and_headers(
    api_client: Client,
    settings,
    tmp_path: Path,
) -> None:
    dist_dir = tmp_path / 'dist'
    dist_dir.mkdir(parents=True, exist_ok=True)
    png_stub = b'\x89PNG\r\n\x1a\nfake-png-data'
    (dist_dir / 'manifest.webmanifest').write_text(
        '{"name":"Minhas Finanças","display":"standalone"}',
        encoding='utf-8',
    )
    (dist_dir / 'sw.js').write_text(
        'self.addEventListener("fetch", () => {});',
        encoding='utf-8',
    )
    (dist_dir / 'icon-192.png').write_bytes(png_stub)
    (dist_dir / 'icon-512.png').write_bytes(png_stub)
    (dist_dir / 'icon-512-maskable.png').write_bytes(png_stub)
    (dist_dir / 'icon.svg').write_text('<svg></svg>', encoding='utf-8')
    settings.FRONTEND_DIST_DIR = dist_dir

    manifest_resp = api_client.get('/manifest.webmanifest')
    assert manifest_resp.status_code == 200
    assert 'application/manifest+json' in manifest_resp['Content-Type'].lower()
    assert manifest_resp['Cache-Control'] == 'no-cache'

    sw_resp = api_client.get('/sw.js')
    assert sw_resp.status_code == 200
    assert 'application/javascript' in sw_resp['Content-Type'].lower()
    assert sw_resp['Service-Worker-Allowed'] == '/'
    assert sw_resp['Cache-Control'] == 'no-cache'

    for icon_path in (
        '/icon-192.png',
        '/icon-512.png',
        '/icon-512-maskable.png',
    ):
        icon_resp = api_client.get(icon_path)
        assert icon_resp.status_code == 200
        assert 'image/png' in icon_resp['Content-Type'].lower()
        assert icon_resp.content == png_stub

    svg_resp = api_client.get('/icon.svg')
    assert svg_resp.status_code == 200
    assert 'image/svg+xml' in svg_resp['Content-Type'].lower()

    empty_dist = tmp_path / 'empty_pwa_dist'
    empty_dist.mkdir(parents=True, exist_ok=True)
    settings.FRONTEND_DIST_DIR = empty_dist
    assert api_client.get('/manifest.webmanifest').status_code == 404
    assert api_client.get('/sw.js').status_code == 404
    assert api_client.get('/icon-192.png').status_code == 404


@pytest.mark.django_db(transaction=True)
def test_desktop_runtime_boot_and_shutdown(
    settings,
    tmp_path: Path,
) -> None:
    from desktop import (
        find_free_port,
        start_wsgi_server,
        stop_wsgi_server,
        wait_for_health,
    )

    real_index = Path(settings.FRONTEND_DIST_DIR) / 'index.html'
    if not real_index.is_file():
        dist_dir = tmp_path / 'dist'
        dist_dir.mkdir(parents=True, exist_ok=True)
        (dist_dir / 'index.html').write_text(
            '<!doctype html><html><body>Desktop Boot Test</body></html>',
            encoding='utf-8',
        )
        settings.FRONTEND_DIST_DIR = dist_dir

    port = find_free_port('127.0.0.1')
    base_url = f'http://127.0.0.1:{port}'
    server, thread = start_wsgi_server('127.0.0.1', port)

    try:
        health = wait_for_health(base_url, timeout_seconds=10.0)
        assert health['status'] == 'ok'
        assert health['foreign_keys'] is True

        for route in ('/', '/accounts'):
            req = Request(
                f'{base_url}{route}',
                headers={'Connection': 'close'},
            )
            with urlopen(req, timeout=5.0) as response:
                assert response.status == 200
                content_type = response.headers.get('Content-Type', '')
                assert 'text/html' in content_type.lower()
                body = response.read().decode('utf-8', errors='replace')
                assert '<html' in body.lower() or '<!doctype' in body.lower()

        dist_path = Path(settings.FRONTEND_DIST_DIR)
        if (dist_path / 'manifest.webmanifest').is_file():
            manifest_req = Request(
                f'{base_url}/manifest.webmanifest',
                headers={'Connection': 'close'},
            )
            with urlopen(manifest_req, timeout=5.0) as response:
                assert response.status == 200
                content_type = response.headers.get('Content-Type', '')
                assert 'application/manifest+json' in content_type.lower()

        if (dist_path / 'sw.js').is_file():
            sw_req = Request(
                f'{base_url}/sw.js',
                headers={'Connection': 'close'},
            )
            with urlopen(sw_req, timeout=5.0) as response:
                assert response.status == 200
                content_type = response.headers.get('Content-Type', '')
                assert 'application/javascript' in content_type.lower()
                assert response.headers.get('Service-Worker-Allowed') == '/'
    finally:
        stop_wsgi_server(server, thread)

    assert not thread.is_alive()


@pytest.mark.django_db
def test_seed_demo_command_creates_realistic_data_and_is_idempotent() -> None:
    out_first = StringIO()
    call_command(
        'seed_demo',
        count=120,
        profile='DemoTest',
        year=2026,
        stdout=out_first,
    )

    profile = Profile.objects.get(name='DemoTest')
    assert Account.objects.filter(profile=profile).count() == 4
    reserve = Account.objects.get(profile=profile, name='Reserva')
    assert reserve.include_in_balance is False
    assert CreditCard.objects.filter(profile=profile).count() == 4
    assert Tag.objects.filter(profile=profile).count() == 4
    assert (
        CardInvoice.objects.filter(
            credit_card__profile=profile,
            reference_year=2026,
        ).count()
        == 48
    )
    budgets = Budget.objects.filter(profile=profile)
    assert budgets.count() == 8
    assert budgets.filter(scope=BudgetScope.GENERAL).count() == 1
    assert budgets.exclude(scope=BudgetScope.GENERAL).count() == 7

    tx_qs = Transaction.objects.filter(profile=profile)
    assert tx_qs.count() == 120
    assert tx_qs.filter(type=TransactionType.INCOME).exists()
    assert tx_qs.filter(
        type=TransactionType.EXPENSE,
        account__isnull=False,
    ).exists()
    assert tx_qs.filter(
        type=TransactionType.EXPENSE,
        credit_card__isnull=False,
    ).exists()
    assert tx_qs.filter(type=TransactionType.TRANSFER).exists()
    assert TransactionTag.objects.filter(transaction__profile=profile).exists()

    # Second run without --clear must be strictly idempotent
    out_second = StringIO()
    call_command(
        'seed_demo',
        count=120,
        profile='DemoTest',
        year=2026,
        stdout=out_second,
    )
    assert Account.objects.filter(profile=profile).count() == 4
    assert CreditCard.objects.filter(profile=profile).count() == 4
    assert Tag.objects.filter(profile=profile).count() == 4
    assert (
        CardInvoice.objects.filter(
            credit_card__profile=profile,
            reference_year=2026,
        ).count()
        == 48
    )
    assert Budget.objects.filter(profile=profile).count() == 8
    assert Transaction.objects.filter(profile=profile).count() == 120

    # --clear resets and repopulates cleanly
    out_clear = StringIO()
    call_command(
        'seed_demo',
        count=60,
        profile='DemoTest',
        year=2026,
        clear=True,
        stdout=out_clear,
    )
    assert Account.objects.filter(profile=profile).count() == 4
    assert CreditCard.objects.filter(profile=profile).count() == 4
    assert Budget.objects.filter(profile=profile).count() == 8
    assert Transaction.objects.filter(profile=profile).count() == 60


@pytest.mark.django_db
def test_n_plus_one_query_audit_across_core_endpoints(
    api_client: Client,
    profile_headers,
    django_assert_max_num_queries,
) -> None:
    call_command(
        'seed_demo',
        count=50,
        profile='AuditNPlusOneSmall',
        year=2026,
        stdout=StringIO(),
    )
    call_command(
        'seed_demo',
        count=200,
        profile='AuditNPlusOne',
        year=2026,
        stdout=StringIO(),
    )
    small_profile = Profile.objects.get(name='AuditNPlusOneSmall')
    large_profile = Profile.objects.get(name='AuditNPlusOne')
    small_headers = profile_headers(small_profile)
    large_headers = profile_headers(large_profile)

    endpoints_with_limits = (
        ('/api/v1/accounts?year=2026&month=6', 8),
        ('/api/v1/cards?year=2026&month=6', 8),
        ('/api/v1/budgets?year=2026&month=6', 9),
        ('/api/v1/transactions?year=2026&month=6&page_size=50', 8),
        ('/api/v1/analytics/overview?year=2026&month=6', 10),
        ('/api/v1/dashboard?year=2026&month=6', 45),
    )

    small_counts: dict[str, int] = {}
    large_counts: dict[str, int] = {}

    for path, max_queries in endpoints_with_limits:
        with CaptureQueriesContext(connection) as small_ctx:
            small_resp = api_client.get(path, headers=small_headers)
        assert small_resp.status_code == 200, f'Status inesperado em {path}'
        small_counts[path] = len(small_ctx)

        with django_assert_max_num_queries(max_queries):
            with CaptureQueriesContext(connection) as large_ctx:
                large_resp = api_client.get(path, headers=large_headers)
        assert large_resp.status_code == 200, f'Status inesperado em {path}'
        large_counts[path] = len(large_ctx)

        # Query count must stay constant (O(1)) between 50 and 200 rows
        assert large_counts[path] == small_counts[path], (
            f'Possível N+1 em {path}: '
            f'50 txs={small_counts[path]} queries vs '
            f'200 txs={large_counts[path]} queries'
        )

    tx_data = api_client.get(
        '/api/v1/transactions?year=2026&month=6&page_size=50',
        headers=large_headers,
    ).json()
    assert tx_data['total'] > 0
    assert len(tx_data['items']) > 0


@pytest.mark.django_db
def test_performance_benchmark_10k_transactions(
    api_client: Client,
    profile_headers,
) -> None:
    seed_start = time.perf_counter()
    call_command(
        'seed_demo',
        count=10000,
        profile='Bench10k',
        year=2026,
        stdout=StringIO(),
    )
    seed_elapsed_ms = (time.perf_counter() - seed_start) * 1000.0

    profile = Profile.objects.get(name='Bench10k')
    assert Transaction.objects.filter(profile=profile).count() == 10000
    headers = profile_headers(profile)

    endpoints = (
        '/api/v1/accounts?year=2026&month=6',
        '/api/v1/cards?year=2026&month=6',
        '/api/v1/budgets?year=2026&month=6',
        '/api/v1/transactions?year=2026&month=6&page_size=50',
        '/api/v1/dashboard?year=2026&month=6',
    )

    latencies_ms: dict[str, float] = {}
    payloads: dict[str, dict] = {}

    for path in endpoints:
        start = time.perf_counter()
        resp = api_client.get(path, headers=headers)
        elapsed_ms = (time.perf_counter() - start) * 1000.0
        assert resp.status_code == 200, f'Falha em {path}'
        latencies_ms[path] = elapsed_ms
        payloads[path] = resp.json()
        assert elapsed_ms < 250.0, (
            f'Endpoint {path} excedeu 250ms com 10k lançamentos: '
            f'{elapsed_ms:.2f}ms'
        )

    assert len(payloads['/api/v1/accounts?year=2026&month=6']['items']) == 4
    assert len(payloads['/api/v1/cards?year=2026&month=6']['items']) == 4
    assert len(payloads['/api/v1/budgets?year=2026&month=6']['items']) == 8
    tx_url = '/api/v1/transactions?year=2026&month=6&page_size=50'
    tx_payload = payloads[tx_url]
    assert tx_payload['total'] > 500
    assert len(tx_payload['items']) == 50
    dash_payload = payloads['/api/v1/dashboard?year=2026&month=6']
    assert len(dash_payload['accounts']) == 4
    assert len(dash_payload['budgets']) == 8
    assert dash_payload['kpis']['total_spent']['amount_cents'] > 0
    assert seed_elapsed_ms < 10000.0
