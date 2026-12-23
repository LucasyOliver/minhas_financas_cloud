#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
DATA_DIR="${PROJECT_DIR}/data"
DIST_INDEX="${PROJECT_DIR}/frontend/dist/index.html"

HOST="${MINHAS_FINANCAS_HOST:-127.0.0.1}"
PORT="${MINHAS_FINANCAS_PORT:-18421}"
APP_URL="http://${HOST}:${PORT}"

mkdir -p "${DATA_DIR}"
cd "${PROJECT_DIR}"

resolve_python() {
  if [[ -x "${PROJECT_DIR}/.venv/bin/python" ]]; then
    echo "${PROJECT_DIR}/.venv/bin/python"
    return 0
  fi
  if command -v python3 >/dev/null 2>&1; then
    command -v python3
    return 0
  fi
  if command -v python >/dev/null 2>&1; then
    command -v python
    return 0
  fi
  return 1
}

if ! PYTHON_BIN="$(resolve_python)"; then
  printf 'ERRO: Python não encontrado. Instale com: pkg install python\n' >&2
  exit 1
fi

if [[ ! -f "${DIST_INDEX}" ]]; then
  printf 'frontend/dist/index.html não encontrado; compilando frontend...\n'
  if ! command -v npm >/dev/null 2>&1; then
    printf 'ERRO: npm não encontrado. Instale Node.js com: pkg install nodejs\n' >&2
    exit 1
  fi
  npm --prefix "${PROJECT_DIR}/frontend" run build
fi

cat <<EOF
==============================================================
 Minhas Finanças — Modo Offline Android (Termux + PWA)
==============================================================
 Endereço local : ${APP_URL}

 Como instalar como aplicativo (PWA) no Google Chrome:
   1. Mantenha este terminal Termux aberto em segundo plano.
   2. Abra ${APP_URL} no Google Chrome do Android.
   3. Toque no menu (⋮) -> "Instalar aplicativo" ou
      "Adicionar à tela inicial".

 Dicas úteis no Termux:
   - Sincronização em Nuvem: em Configurações -> Sincronização
     em Nuvem, aponte para sua pasta sincronizada em
     ~/storage/shared/<sua-pasta> (via DriveSync/FolderSync/
     OneSync/Syncthing) ou configure o rclone.
   - Para evitar que o Android suspenda o servidor enquanto
     usa o app, rode antes: termux-wake-lock

 Pressione Ctrl+C para encerrar o servidor com segurança.
==============================================================
EOF

exec "${PYTHON_BIN}" "${PROJECT_DIR}/desktop.py" \
  --no-window \
  --host "${HOST}" \
  --port "${PORT}" \
  "$@"
