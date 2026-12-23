from __future__ import annotations

import argparse
import json
import os
import re
import socket
import sys
import threading
import time
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

BASE_DIR = Path(__file__).resolve().parent
BACKEND_DIR = BASE_DIR / 'backend'
DEFAULT_HOST = '127.0.0.1'
WINDOW_TITLE = 'Minhas Finanças'
WINDOW_WIDTH = 1366
WINDOW_HEIGHT = 860
WINDOW_MIN_SIZE = (1024, 680)


def _configure_backend_path() -> None:
    backend_str = str(BACKEND_DIR)
    if backend_str not in sys.path:
        sys.path.insert(0, backend_str)
    os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'core.settings')


def find_free_port(host: str = DEFAULT_HOST) -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind((host, 0))
        return int(sock.getsockname()[1])


def prepare_runtime_environment() -> None:
    _configure_backend_path()

    (BASE_DIR / 'data').mkdir(parents=True, exist_ok=True)
    (BASE_DIR / 'data' / 'attachments').mkdir(parents=True, exist_ok=True)

    import django
    from django.conf import settings
    from django.core.management import call_command

    django.setup()

    Path(settings.DATA_DIR).mkdir(parents=True, exist_ok=True)
    Path(settings.ATTACHMENTS_DIR).mkdir(parents=True, exist_ok=True)
    call_command('migrate', interactive=False, verbosity=0)


def start_wsgi_server(
    host: str,
    port: int,
) -> tuple[Any, threading.Thread]:
    _configure_backend_path()

    from core.wsgi import application
    from waitress import create_server

    server = create_server(
        application,
        host=host,
        port=port,
        threads=6,
    )
    thread = threading.Thread(
        target=server.run,
        name='minhas-financas-waitress',
        daemon=True,
    )
    thread.start()
    return server, thread


def stop_wsgi_server(server: Any, thread: threading.Thread) -> None:
    dispatcher = getattr(server, 'task_dispatcher', None)
    if dispatcher is not None:
        dispatcher.shutdown(cancel_pending=False, timeout=2)
    server.close()
    thread.join(timeout=3.0)


def wait_for_health(
    base_url: str,
    timeout_seconds: float = 15.0,
) -> dict[str, Any]:
    health_url = f'{base_url.rstrip("/")}/api/v1/health'
    deadline = time.monotonic() + timeout_seconds
    last_error: str = 'servidor indisponível'

    while time.monotonic() < deadline:
        remaining = max(0.1, deadline - time.monotonic())
        try:
            request = Request(
                health_url,
                headers={
                    'Accept': 'application/json',
                    'Connection': 'close',
                },
            )
            with urlopen(request, timeout=min(2.0, remaining)) as response:
                if response.status == 200:
                    payload = json.loads(response.read().decode('utf-8'))
                    if isinstance(payload, dict):
                        return payload
                    last_error = 'resposta de health inválida'
                else:
                    last_error = f'status inesperado {response.status}'
        except (URLError, HTTPError, OSError, json.JSONDecodeError) as exc:
            last_error = str(exc)

        time.sleep(0.15)

    raise TimeoutError(
        f'Timeout aguardando {health_url} ({timeout_seconds}s): {last_error}'
    )


def _fetch_url(url: str, timeout: float = 5.0) -> tuple[int, str, str]:
    request = Request(url, headers={'Connection': 'close'})
    try:
        with urlopen(request, timeout=timeout) as response:
            content_type = response.headers.get('Content-Type', '')
            body = response.read().decode('utf-8', errors='replace')
            return response.status, content_type, body
    except HTTPError as exc:
        content_type = exc.headers.get('Content-Type', '')
        body = exc.read().decode('utf-8', errors='replace')
        return exc.code, content_type, body


def _run_headless_check(base_url: str) -> int:
    health = wait_for_health(base_url)
    if health.get('status') != 'ok':
        print(
            f'[ERRO] /api/v1/health retornou payload inesperado: {health}',
            file=sys.stderr,
        )
        return 1

    print(
        '[OK] GET /api/v1/health -> 200 '
        f'(status={health.get("status")}, '
        f'journal={health.get("db_journal_mode")}, '
        f'fk={health.get("foreign_keys")}, '
        f'version={health.get("app_version")})'
    )

    for route in ('/', '/accounts'):
        status, content_type, body = _fetch_url(f'{base_url}{route}')
        if status != 200 or 'text/html' not in content_type.lower():
            print(
                f'[ERRO] GET {route} -> {status} ({content_type}). '
                'Compile o frontend com: npm --prefix frontend run build',
                file=sys.stderr,
            )
            return 1
        print(f'[OK] GET {route} -> {status} ({content_type})')

        if route == '/':
            asset_match = re.search(r'(?:src|href)="(/assets/[^"]+)"', body)
            if asset_match:
                asset_path = asset_match.group(1)
                asset_status, asset_type, _ = _fetch_url(
                    f'{base_url}{asset_path}'
                )
                if asset_status != 200:
                    print(
                        f'[ERRO] GET {asset_path} -> {asset_status}',
                        file=sys.stderr,
                    )
                    return 1
                print(
                    f'[OK] GET {asset_path} -> {asset_status} ({asset_type})'
                )

    not_found_status, not_found_type, _ = _fetch_url(
        f'{base_url}/api/v1/__nonexistent__'
    )
    if not_found_status != 404 or 'application/json' not in not_found_type:
        print(
            f'[ERRO] GET /api/v1/__nonexistent__ -> '
            f'{not_found_status} ({not_found_type})',
            file=sys.stderr,
        )
        return 1
    print(
        f'[OK] GET /api/v1/__nonexistent__ -> '
        f'{not_found_status} ({not_found_type})'
    )
    return 0


def _build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description='Launcher desktop local do Minhas Finanças.'
    )
    parser.add_argument(
        '--headless-check',
        action='store_true',
        help=(
            'Inicia o servidor WSGI local, valida /api/v1/health, / e '
            '/accounts e encerra em seguida.'
        ),
    )
    parser.add_argument(
        '--host',
        default=DEFAULT_HOST,
        help='Host local para bind do servidor WSGI (padrão: 127.0.0.1).',
    )
    parser.add_argument(
        '--port',
        type=int,
        default=0,
        help='Porta TCP local (0 seleciona uma porta livre automaticamente).',
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _build_arg_parser().parse_args(argv)

    webview_module: Any = None
    if not args.headless_check:
        try:
            import webview as webview_module
        except ImportError:
            print(
                'PyWebView não está instalado neste ambiente.\n'
                'Instale o grupo opcional desktop com:\n'
                '  poetry install --with desktop\n'
                'Ou execute a validação sem interface gráfica com:\n'
                '  poetry run python desktop.py --headless-check',
                file=sys.stderr,
            )
            return 1

    prepare_runtime_environment()

    port = args.port or find_free_port(args.host)
    base_url = f'http://{args.host}:{port}'
    server, thread = start_wsgi_server(args.host, port)

    try:
        if args.headless_check:
            return _run_headless_check(base_url)

        wait_for_health(base_url)
        webview_module.create_window(
            WINDOW_TITLE,
            url=base_url,
            width=WINDOW_WIDTH,
            height=WINDOW_HEIGHT,
            min_size=WINDOW_MIN_SIZE,
        )
        webview_module.start()
        return 0
    finally:
        stop_wsgi_server(server, thread)


if __name__ == '__main__':
    raise SystemExit(main())
