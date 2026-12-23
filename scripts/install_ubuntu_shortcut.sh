#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

APPLICATIONS_DIR="${HOME}/.local/share/applications"
DESKTOP_FILE="${APPLICATIONS_DIR}/minhas-financas.desktop"
LAUNCH_SCRIPT="${PROJECT_DIR}/scripts/launch_desktop.sh"
ICON_PATH="${PROJECT_DIR}/assets/minhas-financas.svg"

if [[ ! -f "${LAUNCH_SCRIPT}" ]]; then
  printf 'ERRO: script de lançamento não encontrado em %s\n' "${LAUNCH_SCRIPT}" >&2
  exit 1
fi

if [[ ! -f "${ICON_PATH}" ]]; then
  printf 'ERRO: ícone SVG não encontrado em %s\n' "${ICON_PATH}" >&2
  exit 1
fi

chmod +x "${LAUNCH_SCRIPT}"
mkdir -p "${APPLICATIONS_DIR}"

cat > "${DESKTOP_FILE}" <<EOF
[Desktop Entry]
Type=Application
Version=1.0
Name=Minhas Finanças
GenericName=Gerenciador Financeiro
Comment=Controle financeiro pessoal local-first
Exec=${LAUNCH_SCRIPT}
Icon=${ICON_PATH}
Terminal=false
Categories=Office;Finance;
Keywords=financas;finance;orcamento;contas;cartoes;
StartupWMClass=MinhasFinancas
EOF

chmod 644 "${DESKTOP_FILE}"

if command -v desktop-file-validate >/dev/null 2>&1; then
  desktop-file-validate "${DESKTOP_FILE}"
fi

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "${APPLICATIONS_DIR}"
fi

printf 'Atalho instalado com sucesso em: %s\n' "${DESKTOP_FILE}"
printf 'Launcher: %s\n' "${LAUNCH_SCRIPT}"
printf 'Ícone: %s\n' "${ICON_PATH}"
