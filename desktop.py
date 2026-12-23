from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import webbrowser
from http.client import HTTPException
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

BASE_DIR = Path(__file__).resolve().parent
BACKEND_DIR = BASE_DIR / 'backend'
DEFAULT_HOST = '127.0.0.1'
LAN_BIND_HOST = '0.0.0.0'
DEFAULT_DESKTOP_PORT = 18421
WINDOW_TITLE = 'Minhas Finanças'
WINDOW_WIDTH = 1366
WINDOW_HEIGHT = 860
WINDOW_MIN_SIZE = (1024, 680)
CHROMIUM_BINARIES = (
    'google-chrome',
    'chromium',
    'chromium-browser',
    'brave-browser',
    'msedge',
    'chrome',
)
WINDOWS_CHROMIUM_RELATIVE_PATHS = (
    Path('Google') / 'Chrome' / 'Application' / 'chrome.exe',
    Path('Microsoft') / 'Edge' / 'Application' / 'msedge.exe',
    Path('BraveSoftware') / 'Brave-Browser' / 'Application' / 'brave.exe',
    Path('Chromium') / 'Application' / 'chrome.exe',
)


def _configure_backend_path() -> None:
    backend_str = str(BACKEND_DIR)
    if backend_str not in sys.path:
        sys.path.insert(0, backend_str)
    os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'core.settings')


def _health_host(host: str) -> str:
    if host in {'', '0.0.0.0', '::'}:
        return DEFAULT_HOST
    return host


def get_local_ip() -> str:
    """Descobre o IP local preferencial da interface de rede Wi-Fi/LAN."""
    for target in (('8.8.8.8', 80), ('10.255.255.255', 1)):
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
                sock.connect(target)
                candidate = str(sock.getsockname()[0])
                if candidate and not candidate.startswith('127.'):
                    return candidate
        except OSError:
            continue

    try:
        hostname_ip = socket.gethostbyname(socket.gethostname())
        if hostname_ip and not hostname_ip.startswith('127.'):
            return hostname_ip
    except OSError:
        pass

    return DEFAULT_HOST


def find_free_port(host: str = DEFAULT_HOST) -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind((host, 0))
        return int(sock.getsockname()[1])


def _is_healthy_instance(base_url: str, timeout: float = 1.0) -> bool:
    health_url = f'{base_url.rstrip("/")}/api/v1/health'
    request = Request(
        health_url,
        headers={
            'Accept': 'application/json',
            'Connection': 'close',
        },
    )
    try:
        with urlopen(request, timeout=timeout) as response:
            if response.status != 200:
                return False
            payload = json.loads(response.read().decode('utf-8'))
            return isinstance(payload, dict) and payload.get('status') == 'ok'
    except (
        URLError,
        HTTPError,
        HTTPException,
        OSError,
        json.JSONDecodeError,
        UnicodeDecodeError,
    ):
        return False


def resolve_desktop_port(
    host: str = DEFAULT_HOST,
    preferred_port: int = DEFAULT_DESKTOP_PORT,
) -> tuple[int, bool]:
    check_host = _health_host(host)
    base_url = f'http://{check_host}:{preferred_port}'
    if _is_healthy_instance(base_url):
        return preferred_port, True

    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            sock.bind((host, preferred_port))
            return preferred_port, False
    except OSError:
        return find_free_port(host), False


def _resolve_lan_port(
    host: str,
    preferred_port: int = DEFAULT_DESKTOP_PORT,
) -> int:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            sock.bind((host, preferred_port))
            return preferred_port
    except OSError:
        return find_free_port(host)


def prepare_runtime_environment() -> None:
    _configure_backend_path()

    (BASE_DIR / 'data').mkdir(parents=True, exist_ok=True)
    (BASE_DIR / 'data' / 'attachments').mkdir(parents=True, exist_ok=True)
    (BASE_DIR / 'data' / 'backups').mkdir(parents=True, exist_ok=True)

    import django
    from django.conf import settings
    from django.core.management import call_command

    django.setup()

    Path(settings.DATA_DIR).mkdir(parents=True, exist_ok=True)
    Path(settings.ATTACHMENTS_DIR).mkdir(parents=True, exist_ok=True)
    backups_dir = getattr(settings, 'BACKUPS_DIR', None)
    if backups_dir is not None:
        Path(backups_dir).mkdir(parents=True, exist_ok=True)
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
        except (
            URLError,
            HTTPError,
            HTTPException,
            OSError,
            json.JSONDecodeError,
            UnicodeDecodeError,
        ) as exc:
            last_error = str(exc)

        time.sleep(0.15)

    raise TimeoutError(
        f'Timeout aguardando {health_url} ({timeout_seconds}s): {last_error}'
    )


def _find_chromium_binary() -> str | None:
    for binary in CHROMIUM_BINARIES:
        resolved = shutil.which(binary)
        if resolved:
            return resolved

    if sys.platform == 'win32':
        env_roots = (
            os.environ.get('PROGRAMFILES'),
            os.environ.get('PROGRAMFILES(X86)'),
            os.environ.get('LOCALAPPDATA'),
        )
        for root in env_roots:
            if not root:
                continue
            root_path = Path(root)
            for rel_path in WINDOWS_CHROMIUM_RELATIVE_PATHS:
                candidate = root_path / rel_path
                if candidate.is_file():
                    return str(candidate)

    return None


def launch_desktop_window(
    base_url: str,
    title: str = WINDOW_TITLE,
    *,
    wait_on_browser_fallback: bool = True,
) -> int:
    try:
        import webview as webview_module
    except ImportError:
        webview_module = None

    if webview_module is not None:
        try:
            webview_module.create_window(
                title,
                url=base_url,
                width=WINDOW_WIDTH,
                height=WINDOW_HEIGHT,
                min_size=WINDOW_MIN_SIZE,
            )
            webview_module.start()
            return 0
        except Exception as exc:
            print(
                f'[AVISO] PyWebView indisponível ({exc}); '
                'usando janela dedicada do navegador.',
                file=sys.stderr,
            )

    browser_bin = _find_chromium_binary()
    if browser_bin is not None:
        profile_dir = BASE_DIR / 'data' / 'browser_profile'
        profile_dir.mkdir(parents=True, exist_ok=True)
        cmd = [
            browser_bin,
            f'--app={base_url}',
            f'--user-data-dir={profile_dir}',
            f'--window-size={WINDOW_WIDTH},{WINDOW_HEIGHT}',
            '--no-first-run',
            '--no-default-browser-check',
        ]
        if sys.platform != 'win32':
            cmd.insert(3, '--class=MinhasFinancas')
        result = subprocess.run(cmd, check=False)
        return int(result.returncode)

    opened = webbrowser.open(base_url)
    if opened:
        print(
            f'Minhas Finanças aberto no navegador em {base_url}. '
            'Pressione Ctrl+C para encerrar.'
        )
    else:
        print(
            f'Acesse o Minhas Finanças no navegador em: {base_url}',
            file=sys.stderr,
        )

    if wait_on_browser_fallback:
        return _wait_until_interrupted()
    return 0


def _wait_until_interrupted() -> int:
    try:
        while True:
            time.sleep(0.5)
    except KeyboardInterrupt:
        print('\nEncerrando Minhas Finanças...')
    return 0


def _print_lan_banner(local_url: str, lan_url: str) -> None:
    port = lan_url.rsplit(':', 1)[-1]
    separator = '=' * 66
    print(separator)
    print('Minhas Finanças — Modo Rede Local (LAN / Wi-Fi)')
    print(separator)
    print(f'Acesso neste computador : {local_url}')
    print(f'Acesso no Android/Wi-Fi : {lan_url}')
    print()
    print('Como instalar como aplicativo (PWA) no Chrome Android via Wi-Fi:')
    print('  (O Chrome exige Secure Context para instalar PWA em IP LAN.)')
    print('  1. Conecte o celular na mesma rede Wi-Fi e abra no Chrome:')
    print('     chrome://flags/#unsafely-treat-insecure-origin-as-secure')
    print(f'  2. Adicione exatamente: {lan_url}')
    print('     mude a flag para "Enabled" e clique em "Relaunch".')
    print(f'  3. Acesse {lan_url} -> Menu (⋮) -> "Instalar aplicativo".')
    print()
    print('Alternativas sem precisar da flag do Chrome (localhost seguro):')
    print(
        f'  - Cabo USB: adb reverse tcp:{port} tcp:{port} '
        f'e abra http://127.0.0.1:{port}'
    )
    print(f'  - Offline no celular via Termux: abra http://127.0.0.1:{port}')
    print()
    print('Pressione Ctrl+C para encerrar o servidor com segurança.')
    print(separator, flush=True)


def _print_headless_server_banner(local_url: str) -> None:
    print(f'Minhas Finanças ativo em: {local_url}')
    print('Abra o endereço acima no navegador (ou instale como PWA).')
    print('Pressione Ctrl+C para encerrar o servidor com segurança.')
    sys.stdout.flush()


def _run_auto_backup_on_close() -> None:
    """Dispara backup automático na nuvem ao fechar, se habilitado."""
    try:
        _configure_backend_path()
        from apps.backups import sync as backup_sync
    except ImportError:
        return
    except Exception as exc:
        print(
            f'[AVISO] Não foi possível carregar sync ao fechar: {exc}',
            file=sys.stderr,
        )
        return

    try:
        hook = getattr(
            backup_sync,
            'run_auto_backup_on_close_if_enabled',
            None,
        )
        if callable(hook):
            result = hook()
            if result is not None:
                filename = getattr(result, 'filename', None)
                if filename:
                    print(
                        '[SYNC] Backup automático enviado para a nuvem: '
                        f'{filename}'
                    )
            return

        get_config = getattr(backup_sync, 'get_sync_config', None)
        push_backup = getattr(backup_sync, 'push_backup_to_cloud', None)
        if not callable(get_config) or not callable(push_backup):
            return

        config = get_config()
        if not getattr(config, 'auto_backup_on_close', False):
            return
        if getattr(config, 'provider', 'none') == 'none':
            return

        print('[SYNC] Enviando backup automático para a nuvem ao fechar...')
        result = push_backup()
        filename = getattr(result, 'filename', '')
        print(
            f'[SYNC] Backup automático concluído com sucesso: {filename}'
            if filename
            else '[SYNC] Backup automático concluído com sucesso.'
        )
    except KeyboardInterrupt:
        print(
            '[AVISO] Backup automático ao fechar interrompido pelo usuário.',
            file=sys.stderr,
        )
    except Exception as exc:
        print(
            f'[AVISO] Falha no backup automático ao fechar: {exc}',
            file=sys.stderr,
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

    dist_dir = BASE_DIR / 'frontend' / 'dist'
    pwa_checks = (
        ('manifest.webmanifest', 'manifest'),
        ('sw.js', 'javascript'),
    )
    for filename, expected_content_type in pwa_checks:
        if (dist_dir / filename).is_file():
            pwa_status, pwa_type, _ = _fetch_url(f'{base_url}/{filename}')
            if (
                pwa_status != 200
                or expected_content_type not in pwa_type.lower()
            ):
                print(
                    f'[ERRO] GET /{filename} -> {pwa_status} ({pwa_type})',
                    file=sys.stderr,
                )
                return 1
            print(f'[OK] GET /{filename} -> {pwa_status} ({pwa_type})')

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
        '--lan',
        action='store_true',
        help=(
            'Expõe o servidor na rede Wi-Fi local (0.0.0.0) com '
            'ALLOWED_HOSTS=* e exibe o link para acesso/PWA no Android.'
        ),
    )
    parser.add_argument(
        '--no-window',
        action='store_true',
        help=(
            'Inicia apenas o servidor WSGI sem abrir janela desktop '
            '(ideal para --lan ou Termux Android, aguardando Ctrl+C).'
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
        help=(
            'Porta TCP local '
            f'(0 usa porta fixa {DEFAULT_DESKTOP_PORT} com fallback livre).'
        ),
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _build_arg_parser().parse_args(argv)
    bind_host = (
        LAN_BIND_HOST if args.lan and args.host == DEFAULT_HOST else args.host
    )

    if args.lan or bind_host in {LAN_BIND_HOST, '::'}:
        os.environ['ALLOWED_HOSTS'] = '*'

    if args.headless_check:
        prepare_runtime_environment()
        port = args.port or find_free_port(bind_host)
        health_url = f'http://{_health_host(bind_host)}:{port}'
        server, thread = start_wsgi_server(bind_host, port)
        try:
            return _run_headless_check(health_url)
        finally:
            stop_wsgi_server(server, thread)

    preferred_port = args.port or DEFAULT_DESKTOP_PORT
    if args.lan:
        port = _resolve_lan_port(bind_host, preferred_port)
        already_running = False
    else:
        port, already_running = resolve_desktop_port(
            bind_host,
            preferred_port,
        )

    local_url = f'http://{_health_host(bind_host)}:{port}'

    if already_running:
        if args.no_window:
            print(f'Minhas Finanças já está em execução em: {local_url}')
            return 0
        return launch_desktop_window(
            local_url,
            title=WINDOW_TITLE,
            wait_on_browser_fallback=False,
        )

    prepare_runtime_environment()
    server, thread = start_wsgi_server(bind_host, port)

    try:
        wait_for_health(local_url)
        if args.lan:
            lan_ip = get_local_ip()
            lan_url = f'http://{lan_ip}:{port}'
            _print_lan_banner(local_url, lan_url)

        if args.no_window:
            if not args.lan:
                _print_headless_server_banner(local_url)
            return _wait_until_interrupted()

        return launch_desktop_window(
            local_url,
            title=WINDOW_TITLE,
            wait_on_browser_fallback=True,
        )
    except KeyboardInterrupt:
        print('\nEncerrando Minhas Finanças...')
        return 0
    finally:
        stop_wsgi_server(server, thread)
        _run_auto_backup_on_close()


if __name__ == '__main__':
    raise SystemExit(main())
