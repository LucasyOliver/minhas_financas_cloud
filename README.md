# Minhas Finanças Desktop

Aplicativo **local-first**, **multi-perfil** e **single-user** para controle financeiro pessoal, construído com **Django + Django Ninja + SQLite (WAL)** no backend, **React + TypeScript + Tailwind CSS + Recharts** no frontend e empacotado nativamente com **PyWebView + Waitress + WhiteNoise** — pronto para **Ubuntu/Linux**, **Windows 10/11** e **Android (Wi-Fi + PWA ou 100% offline via Termux)**, com **Sincronização de Backups em Nuvem** agnóstica (Google Drive, OneDrive, Dropbox, Syncthing, Nextcloud e +70 provedores via `rclone`).

---

## Visão Geral e Funcionalidades

- **Multi-perfil desde o boot:** inicia pronto no perfil padrão `"Pessoal"` e permite criar e alternar entre perfis isolados (`X-Profile-Id`).
- **Contas Bancárias e Carteiras:** saldo inicial, atual e previsto; transferências (neutras, valor poupado e resgates conforme `include_in_balance`); ajuste de saldo e arquivamento.
- **Lançamentos e Extrato:** receitas, despesas e transferências com **3 datas** (Lançamento, Vencimento e Efetivação), efetivação rápida e em lote, notas e anexos locais (`data/attachments/`, até 10 MB).
- **Recorrências (Fixas e Parceladas):** parcelamento com parcela inicial `>= 1`, recorrências fixas com materialização sob demanda e edição/exclusão nos escopos `only_this`, `this_and_future` e `all`.
- **Cartões de Crédito e Faturas:** fechamento por dias antes do vencimento (`days_before_due`) ou dia fixo (`fixed_day`), limite em aberto e disponível (inclusive negativo), pagamento integral/parcial/múltiplas contas, crédito excedente (`carryover_credit_cents`) e reabertura atômica de fatura.
- **Orçamentos:** abas de Despesas e Receitas, escopos Geral/Categoria/Subcategoria + filtros de Tags e Cartões, histórico mensal de limites, alertas visuais e marcador temporal **"Hoje"**.
- **Dashboard, Gráficos e Relatórios Avançados:** KPIs comparativos contra o mês anterior, ranking de categorias, evolução diária/mensal com subcategorias, fluxo de caixa, drill-down (`Vertical`, `Horizontal`, `Donut`, `Lista`) e **Filtros Salvos**.
- **Multiplataforma & PWA Mobile:** janela desktop dedicada no Ubuntu e Windows, layout responsivo com drawer mobile e manifesto **PWA instalável** para Android.
- **Backup Local & Sincronização em Nuvem:** snapshots `.zip` WAL-safe com checksum SHA-256 + backup de segurança `pre_restore_*.zip` antes de qualquer restauração, envio automático ao fechar o app desktop e sincronização entre PC e celular.
- **Produtividade Desktop:** tema Claro/Escuro persistente, paleta de comandos (`Ctrl+K`) e atalhos de teclado globais.

---

## Stack Tecnológica

| Camada | Tecnologias |
|---|---|
| **Backend & API** | Python 3.12–3.14, Django 5.1+, Django Ninja 1.3+, SQLite (`WAL` + `foreign_keys=ON`), `python-decouple` |
| **Runtime Desktop & LAN** | Waitress (servidor WSGI em thread daemon), WhiteNoise (`frontend/dist` + fallback SPA), PyWebView / Chrome / Edge `--app=` |
| **Frontend & PWA** | React 19, TypeScript (strict), Vite 6, Tailwind CSS v4, TanStack Query, React Router 7, Recharts, Lucide Icons, Web App Manifest |
| **Qualidade & Automação** | Poetry, Ruff (`line-length = 79`, aspas simples), Taskipy, Pytest + Pytest-Django + Pytest-Cov |

---

## Instalação no Ubuntu / Linux

### Pré-requisitos

- **Python** `3.12`, `3.13` ou `3.14`
- **Poetry** `>= 1.9`
- **Node.js** `>= 20` e **npm**
- **Google Chrome / Chromium / Brave** (para janela dedicada `--app=`) ou bindings GTK/Qt para o PyWebView nativo

### Passo a passo

1. **Clonar o repositório e instalar dependências:**

   ```bash
   git clone <URL-DO-REPOSITORIO> minhas_financas_desktop
   cd minhas_financas_desktop
   poetry install --with desktop
   npm --prefix frontend install
   ```

2. **Compilar o frontend:**

   ```bash
   poetry run task build-frontend
   ```

3. **Instalar no Menu de Aplicativos e fixar no Dock:**

   ```bash
   bash scripts/install_ubuntu_shortcut.sh
   ```

   O script cria `~/.local/share/applications/minhas-financas.desktop` com o ícone vetorial `assets/minhas-financas.svg` e `StartupWMClass=MinhasFinancas`, apontando para `scripts/launch_desktop.sh` (que compila o frontend automaticamente se `frontend/dist/index.html` estiver ausente e grava logs em `data/desktop.log`).

   Depois da instalação:
   - Abra a busca de aplicativos do Ubuntu e pesquise por **"Minhas Finanças"**;
   - Clique com o botão direito no ícone e escolha **"Fixar no painel" / "Adicionar aos favoritos"** para mantê-lo no Dock.

4. **Ou abrir diretamente pelo terminal:**

   ```bash
   poetry run task desktop
   ```

---

## Instalação no Windows 10 / 11

### Pré-requisitos

- **Python** `3.12` ou `3.13` (marque **"Add python.exe to PATH"** no instalador)
- **Poetry** `>= 1.9` (ex.: `pipx install poetry` ou instalador oficial)
- **Node.js** `>= 20` LTS (inclui `npm`)
- **Microsoft Edge WebView2 Runtime** (já vem pré-instalado no Windows 10 atualizado e no Windows 11; o launcher também suporta **Google Chrome** e **Microsoft Edge** em modo `--app=` automaticamente)

### Passo a passo (PowerShell)

1. **Clonar o repositório:**

   ```powershell
   git clone <URL-DO-REPOSITORIO> minhas_financas_desktop
   cd minhas_financas_desktop
   ```

2. **Configurar Poetry com `.venv` local e instalar dependências:**

   ```powershell
   poetry config virtualenvs.in-project true --local
   poetry install --with desktop
   npm --prefix frontend install
   ```

3. **Compilar o frontend:**

   ```powershell
   poetry run task build-frontend
   ```

4. **Criar atalhos na Área de Trabalho e no Menu Iniciar (sem janela preta de console):**

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\install_windows_shortcut.ps1
   ```

   O script cria **"Minhas Finanças.lnk"** na **Área de Trabalho** e em `%APPDATA%\Microsoft\Windows\Start Menu\Programs`, apontando para `scripts\launch_desktop.bat` com `WindowStyle = 7` (execução limpa via `.venv\Scripts\pythonw.exe` sem abrir console).

5. **Ou executar diretamente sem atalho:**

   ```powershell
   scripts\launch_desktop.bat
   ```

   *(Se `frontend\dist\index.html` ainda não existir, o `launch_desktop.bat` compila o frontend automaticamente antes de abrir a janela.)*

---

## Uso no Android

O **Minhas Finanças** possui interface responsiva com menu lateral deslizante (drawer) e **PWA instalável** no Google Chrome do Android. Você pode escolher entre **2 modos de uso**:

### Opção 1 — Via Wi-Fi Local + PWA Instalável (usando o PC como servidor)

Ideal quando você quer acessar e lançar despesas pelo celular em casa, usando o banco de dados ao vivo do seu computador sem precisar sincronizar arquivos:

1. **No computador (Ubuntu ou Windows), inicie o servidor em modo LAN:**

   ```bash
   poetry run task lan
   ```

   *(Equivalente a `poetry run python desktop.py --lan --no-window`.)*

   O terminal exibirá automaticamente o endereço da sua rede Wi-Fi, por exemplo:

   ```text
   Acesso neste computador : http://127.0.0.1:18421
   Acesso no Android/Wi-Fi : http://192.168.1.50:18421
   ```

   > **Firewall:** certifique-se de que o computador e o celular estão na mesma rede Wi-Fi e que a porta TCP `18421` está liberada na rede privada (no Ubuntu: `sudo ufw allow 18421/tcp`; no Windows: permita acesso em **Redes Privadas** quando o Firewall do Windows solicitar).

2. **Liberar *Secure Context* no Google Chrome do Android (feito uma única vez por IP LAN):**

   > **Por que isso é necessário?** Por padrão, o Google Chrome no Android exige um *Secure Context* (`HTTPS` ou `http://127.0.0.1`) para registrar o *Service Worker* e exibir a opção **"Instalar aplicativo"** (PWA / WebAPK). Como a rede Wi-Fi doméstica usa HTTP em um IP local (`http://192.168.x.x:18421`), basta adicionar esse endereço na flag nativa do Chrome:

   - No **Google Chrome do Android**, digite na barra de endereço:

     ```text
     chrome://flags/#unsafely-treat-insecure-origin-as-secure
     ```

   - No campo de texto da opção **Insecure origins treated as secure**, cole exatamente a URL exibida pelo servidor (por exemplo, `http://192.168.1.50:18421`);
   - Mude o seletor para **Enabled** e toque em **Relaunch** (o Chrome reiniciará aplicando a permissão);
   - Acesse `http://<IP-DO-PC>:18421` no Chrome → toque no menu **`⋮`** (canto superior direito) → **"Instalar aplicativo"**;
   - O ícone do **Minhas Finanças** aparecerá na tela inicial e abrirá em tela cheia como aplicativo nativo.

3. **Alternativa por cabo USB (sem precisar da flag do Chrome):**

   Se preferir não configurar a flag do Chrome, conecte o celular ao PC via USB com **Depuração USB** habilitada e redirecione a porta local com o ADB:

   ```bash
   adb reverse tcp:18421 tcp:18421
   ```

   Depois, abra **`http://127.0.0.1:18421`** no Chrome do Android e toque em **`⋮` → "Instalar aplicativo"**. Como `127.0.0.1` já é tratado como *Secure Context* nativo pelo Chrome, o PWA instala imediatamente sem nenhuma flag (o mesmo vale para a Opção 2 via Termux).

---

### Opção 2 — 100% Offline no Celular via Termux + PWA + Sync

Ideal para usar o aplicativo **na rua, sem internet e sem precisar do PC ligado**, sincronizando os dados depois com a nuvem:

1. **Instale o Termux pelo [F-Droid](https://f-droid.org/packages/com.termux/)** *(evite a versão antiga da Google Play Store)*.

2. **Libere acesso ao armazenamento compartilhado e instale os pacotes base:**

   ```bash
   termux-setup-storage
   pkg update && pkg upgrade -y
   pkg install -y python nodejs git sqlite
   ```

3. **Clone o repositório e instale as dependências:**

   ```bash
   git clone <URL-DO-REPOSITORIO> ~/minhas_financas_desktop
   cd ~/minhas_financas_desktop

   python -m venv .venv
   source .venv/bin/activate
   pip install --upgrade pip
   pip install "django>=5.1,<6" "django-ninja>=1.3,<2" "python-decouple>=3.8" "whitenoise>=6.8" "waitress>=3.0"

   npm --prefix frontend install
   npm --prefix frontend run build
   ```

   *(Dica: também é possível usar `poetry install` no Termux caso já tenha o Poetry instalado, sem o grupo `--with desktop`.)*

4. **Inicie o servidor local no Android:**

   ```bash
   bash scripts/launch_android_termux.sh
   ```

   O script sobe o servidor em `http://127.0.0.1:18421` sem janela desktop e exibe as instruções na tela. *(Opcional: execute `termux-wake-lock` antes para evitar que o Android suspenda o Termux em segundo plano.)*

5. **Instale como PWA no Google Chrome do Android:**
   - Abra **`http://127.0.0.1:18421`** no Chrome do celular;
   - Toque no menu **`⋮`** → **"Instalar aplicativo"** / **"Adicionar à tela inicial"**;
   - Sempre que quiser continuar de onde parou entre celular e PC, use a seção **Sincronização em Nuvem** abaixo.

---

## Sincronização de Backups em Nuvem (Google Drive, OneDrive, Dropbox, Syncthing, Nextcloud / rclone)

O Minhas Finanças mantém sua arquitetura **100% local-first** (SQLite local, sem servidor central de terceiros), mas oferece um motor completo de **Sincronização de Backups em Nuvem** em **Configurações → Sincronização em Nuvem** (`/settings#cloud-sync`).

- Cada envio gera um arquivo `.zip` consistente em modo WAL (`sqlite3.Connection.backup()`) contendo `db.sqlite3`, todos os anexos (`attachments/`) e `manifest.json` com `db_sha256` e `device_name` (nome do computador/celular);
- O app compara automaticamente o hash do banco local com o backup mais recente na nuvem e exibe um aviso discreto no topo quando detectar um backup mais novo vindo de outro dispositivo;
- Antes de importar qualquer backup da nuvem, um backup de segurança `pre_restore_YYYYMMDD_HHMMSS.zip` é salvo automaticamente em `data/backups/`;
- No desktop (Ubuntu e Windows), você pode ativar **"Enviar backup automaticamente ao fechar o app desktop"** para manter a nuvem sempre atualizada ao encerrar a janela.

### Modo 1 — Pasta Sincronizada (Google Drive, OneDrive, Dropbox, Syncthing, Nextcloud)

Escolha **Pasta Sincronizada** em *Configurações → Sincronização em Nuvem* e aponte o caminho da pasta que já sincroniza com sua nuvem favorita:

| Plataforma | Provedor / App | Exemplo de caminho da pasta sincronizada |
|---|---|---|
| **Ubuntu / Linux** | Dropbox / Nextcloud / Insync / Syncthing | `~/Dropbox/MinhasFinancas` ou `~/Sync/MinhasFinancas` |
| **Windows 10/11** | Google Drive para Desktop | `C:\Users\<usuario>\Google Drive\Meu Drive\MinhasFinancas` (ou `G:\Meu Drive\MinhasFinancas`) |
| **Windows 10/11** | OneDrive | `C:\Users\<usuario>\OneDrive\MinhasFinancas` |
| **Windows 10/11** | Dropbox | `C:\Users\<usuario>\Dropbox\MinhasFinancas` |
| **Android (Termux)** | **DriveSync**, **OneSync**, **FolderSync** ou **Syncthing** | `/data/data/com.termux/files/home/storage/shared/MinhasFinancasSync` *(ou `~/storage/shared/MinhasFinancasSync`)* |

**Fluxo diário (PC ↔ Android):**
1. Ao terminar de lançar no PC, clique em **"Enviar para Nuvem Agora"** (ou deixe o envio automático ao fechar ligado).
2. No Android (Termux), aguarde alguns segundos o DriveSync / FolderSync / OneSync / Syncthing baixar o `.zip` novo, abra *Configurações → Sincronização em Nuvem* e toque em **"Importar Mais Recente da Nuvem"**.
3. Quando registrar gastos no celular, toque em **"Enviar para Nuvem Agora"** e importe no PC ao chegar em casa.

---

### Modo 2 — `rclone` (Google Drive, OneDrive, Dropbox e +70 nuvens sem montar pasta)

Ideal no **Ubuntu**, **Windows** e especialmente no **Termux Android**, pois envia e baixa backups diretamente pela API oficial da nuvem sem precisar de app extra sincronizando pastas em segundo plano:

1. **Instale o `rclone`:**
   - **Ubuntu / Debian:** `sudo apt install rclone`
   - **Windows (PowerShell):** `winget install Rclone.Rclone`
   - **Android (Termux):** `pkg install rclone`

2. **Configure seu remoto uma única vez:**

   ```bash
   rclone config
   ```

   Siga o assistente interativo para conectar sua conta (ex.: nome do remoto `gdrive` para Google Drive, `onedrive` para Microsoft OneDrive ou `dropbox` para Dropbox).

3. **Configure no Minhas Finanças:**
   - Abra **Configurações → Sincronização em Nuvem**;
   - Selecione o modo **`rclone`** (o selo verde confirmará que o binário `rclone` foi detectado no sistema);
   - Preencha o campo **Remoto rclone** com algo como `gdrive:MinhasFinancas` ou `onedrive:MinhasFinancas`;
   - Defina o nome do dispositivo (ex.: `Ubuntu-Desktop`, `Windows-PC`, `Android-Termux`) e clique em **Salvar configuração**;
   - Use **"Enviar para Nuvem Agora"** e **"Importar Mais Recente da Nuvem"** com 1 clique.

---

### Modo 3 — Compartilhamento e Importação Manual `.zip` (Google Drive / OneDrive nativo no Android)

Se não quiser configurar pasta sincronizada nem `rclone`:

1. Em **Configurações → Backup e Restauração**, toque em **"Compartilhar (Drive / OneDrive / Apps)"** (no Android/mobile usa a Web Share API nativa; no desktop baixa o `.zip` diretamente);
2. Escolha salvar diretamente no **Google Drive**, **OneDrive**, **Dropbox** ou enviar para si mesmo;
3. No outro dispositivo, abra **Configurações → Restaurar Backup** e selecione o arquivo `.zip` pelo seletor nativo de arquivos (que no Android permite escolher direto da aba do Google Drive ou OneDrive) para continuar exatamente de onde parou.

---

## Execução em Desenvolvimento

Para desenvolver com recarregamento automático (HMR do Vite + proxy `/api` para o Django):

1. **Configurar variáveis de ambiente (opcional):**

   ```bash
   cp .env.example .env
   ```

2. **Aplicar migrações (primeira execução):**

   ```bash
   poetry run task migrate
   ```

   *(Opcional)* Popular dados de demonstração realistas:

   ```bash
   poetry run task seed-demo
   ```

3. **Terminal 1 — Backend Django (porta `8000`):**

   ```bash
   poetry run task dev-backend
   ```

   - API disponível em `http://127.0.0.1:8000/api/v1/`
   - Documentação interativa (Swagger/OpenAPI) em `http://127.0.0.1:8000/api/v1/docs`

4. **Terminal 2 — Frontend Vite (porta `5173`):**

   ```bash
   npm --prefix frontend run dev
   ```

   - Interface disponível em `http://localhost:5173`

---

## Execução em Modo Desktop e Opções CLI (`desktop.py`)

No modo desktop, o `desktop.py` aplica migrações automaticamente, garante os diretórios `data/`, `data/attachments/` e `data/backups/`, resolve a porta fixa local **`18421`** (`http://127.0.0.1:18421` — preservando `localStorage` para tema, perfil ativo e última página visitada), sobe o servidor **Waitress + WhiteNoise** e abre a interface na ordem:

1. **PyWebView** (janela nativa, quando instalado e com backend GUI disponível);
2. **Google Chrome / Chromium / Brave / Microsoft Edge em modo aplicativo (`--app=`)** — janela dedicada sem barra de endereço ou abas, com perfil isolado em `data/browser_profile/`;
3. **Fallback no navegador padrão** do sistema, mantendo o servidor ativo até `Ctrl+C`.

Ao fechar a janela em modo interativo, caso a opção **"Enviar backup automaticamente ao fechar"** esteja habilitada em *Configurações → Sincronização em Nuvem*, o `desktop.py` dispara o envio do backup para a nuvem antes de finalizar.

### Argumentos suportados por `desktop.py`

| Flag | Descrição |
|---|---|
| `--lan` | Escuta em `0.0.0.0` (porta `18421` ou livre), define `ALLOWED_HOSTS=*` e exibe o IP da rede Wi-Fi para acesso/PWA no Android |
| `--no-window` | Inicia apenas o servidor WSGI sem abrir janela desktop (ideal para `--lan` ou Termux Android, aguardando `Ctrl+C`) |
| `--host <ip>` | Host para bind do servidor WSGI (padrão: `127.0.0.1`, ou `0.0.0.0` com `--lan`) |
| `--port <porta>` | Porta TCP desejada (`0` usa a porta fixa `18421` com fallback para porta livre) |
| `--headless-check` | Sobe o servidor, valida `/api/v1/health`, `/`, `/accounts`, assets estáticos e `404` JSON da API, e encerra (ideal para CI) |

---

## Persistência de Dados, Backup e Restauração

Todos os dados do aplicativo ficam salvos localmente dentro da pasta `data/` na raiz do projeto (ignorada pelo Git):

| Caminho | Conteúdo |
|---|---|
| `data/db.sqlite3` | Banco de dados principal SQLite (modo `WAL` + `foreign_keys=ON`) |
| `data/attachments/` | Comprovantes e anexos vinculados aos lançamentos |
| `data/backups/` | Snapshots `.zip` locais e backups automáticos de segurança (`pre_restore_*.zip`) |
| `data/sync_config.json` | Preferências de sincronização em nuvem deste dispositivo |
| `data/browser_profile/` | Perfil isolado usado pela janela Chrome/Chromium/Edge em modo `--app=` |
| `data/desktop.log` | Registro de inicialização e eventuais erros do launcher desktop |

---

## Tasks Taskipy e Comandos Úteis

### Backend & Desktop (`poetry run task <comando>`)

| Task | Comando executado | Descrição |
|---|---|---|
| `dev-backend` | `python backend/manage.py runserver 127.0.0.1:8000` | Inicia o servidor Django de desenvolvimento |
| `migrate` | `python backend/manage.py migrate` | Aplica as migrações do SQLite |
| `makemigrations` | `python backend/manage.py makemigrations` | Gera novas migrações dos apps Django |
| `seed-demo` | `python backend/manage.py seed_demo` | Popula base de demonstração local |
| `build-frontend` | `npm --prefix frontend run build` | Compila o frontend React em `frontend/dist/` |
| `desktop` | `python desktop.py` | Abre a janela desktop nativa (Waitress + WhiteNoise + PyWebView/Browser `--app=`) |
| `desktop-check` | `python desktop.py --headless-check` | Valida boot WSGI, healthcheck, SPA fallback e assets em modo headless |
| `lan` | `python desktop.py --lan --no-window` | Expõe o servidor na rede Wi-Fi local para acesso/PWA no Android |
| `lint` | `ruff check backend desktop.py && ruff format --check backend desktop.py` | Verifica lint e formatação Python com Ruff |
| `format` | `ruff check --fix backend desktop.py && ruff format backend desktop.py` | Corrige imports/lint e formata código Python |
| `test` | `pytest --cov=backend/apps --cov=backend/core --cov-report=term-missing -vv` | Executa toda a suíte Pytest com relatório de cobertura |

### Frontend (`npm --prefix frontend run <script>`)

```bash
npm --prefix frontend run dev        # Servidor de desenvolvimento Vite (HMR)
npm --prefix frontend run typecheck  # Checagem TypeScript strict (tsc --noEmit)
npm --prefix frontend run build      # Build de produção em frontend/dist/
npm --prefix frontend run preview    # Preview local do build gerado
```

---

## Testes e Verificação de Qualidade

Execute o gate completo antes de encerrar alterações:

```bash
poetry run task lint
poetry run task test
npm --prefix frontend run typecheck
npm --prefix frontend run build
poetry run task desktop-check
```

---

## Atalhos de Teclado Globais

Os atalhos são suspensos automaticamente quando o foco está em campos editáveis (`input`, `textarea`, `select`), exceto `Esc` e `Ctrl + Enter`:

| Atalho | Ação |
|---|---|
| `N` | Abrir modal rápido de **Novo Lançamento** (Despesa) |
| `Shift + I` | Novo lançamento como **Receita** |
| `Shift + T` | Novo lançamento como **Transferência** |
| `Shift + C` | Nova **Despesa no Cartão de Crédito** |
| `[` ou `Alt + ←` | Navegar para o **mês anterior** |
| `]` ou `Alt + →` | Navegar para o **próximo mês** |
| `T` | Voltar para o **mês atual (Hoje)** |
| `Ctrl + K` (ou `Cmd + K`) | Abrir **Paleta de Comandos** / busca rápida |
| `/` | Focar na **busca rápida** (ou abrir Paleta de Comandos) |
| `?` | Abrir modal de referência de **Atalhos de Teclado** |
| `G` depois `D` | Ir para **Dashboard** (`/`) |
| `G` depois `A` | Ir para **Contas** (`/accounts`) |
| `G` depois `L` | Ir para **Lançamentos** (`/transactions`) |
| `G` depois `C` | Ir para **Cartões** (`/cards`) |
| `G` depois `B` | Ir para **Orçamentos** (`/budgets`) |
| `G` depois `R` | Ir para **Relatórios** (`/reports`) |
| `Ctrl + Enter` | Salvar formulário/modal aberto |
| `Esc` | Fechar modal, drawer, paleta ou limpar busca |

---

## Documentação Técnica

- [PRD — Requisitos do Produto e Regras de Negócio](docs/PRD.md)
- [DATABASE — Modelagem Relacional, Índices e Queries](docs/DATABASE.md)
- [API_CONTRACT — Contrato da API REST (Django Ninja)](docs/API_CONTRACT.md)
- [SPRINTS — Plano de Execução Incremental](docs/SPRINTS.md)
