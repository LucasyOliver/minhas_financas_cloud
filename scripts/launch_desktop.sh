#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
DATA_DIR="${PROJECT_DIR}/data"
LOG_FILE="${DATA_DIR}/desktop.log"
PYTHON_BIN="${PROJECT_DIR}/.venv/bin/python"
DIST_INDEX="${PROJECT_DIR}/frontend/dist/index.html"

export PATH="${HOME}/.local/bin:/usr/local/bin:/usr/bin:/bin:${PATH}"

mkdir -p "${DATA_DIR}"
cd "${PROJECT_DIR}"

log_msg() {
  printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$1" >> "${LOG_FILE}"
}

if [[ ! -x "${PYTHON_BIN}" ]]; then
  log_msg "ERRO: Python do virtualenv não encontrado em ${PYTHON_BIN}."
  printf 'ERRO: Python do virtualenv não encontrado em %s\n' "${PYTHON_BIN}" >&2
  exit 1
fi

if [[ ! -f "${DIST_INDEX}" ]]; then
  log_msg "frontend/dist/index.html não encontrado; compilando frontend..."
  if ! npm --prefix "${PROJECT_DIR}/frontend" run build >> "${LOG_FILE}" 2>&1; then
    log_msg "ERRO: falha ao executar npm --prefix frontend run build."
    printf 'ERRO: falha ao compilar o frontend. Veja %s\n' "${LOG_FILE}" >&2
    exit 1
  fi
fi

log_msg "Iniciando Minhas Finanças Desktop..."

if [[ -t 1 ]]; then
  "${PYTHON_BIN}" "${PROJECT_DIR}/desktop.py" "$@" 2> >(tee -a "${LOG_FILE}" >&2)
else
  exec "${PYTHON_BIN}" "${PROJECT_DIR}/desktop.py" "$@" >> "${LOG_FILE}" 2>&1
fi
