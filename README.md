# Minhas Finanças Cloud

Edição **Cloud-Native** do **Minhas Finanças** (derivada do marco estável **`v1.0.0-desktop`**), projetada para rodar com **custo US$ 0,00/mês** no **Google Cloud Run (Always Free Tier)** + **PostgreSQL Free (Neon / Supabase)** + **Google Cloud Storage Free (5 GB)**, protegida por **Autenticação por Sessão Segura do Django** e instalável como **PWA HTTPS nativo** no Android e no PC em 1 toque.

> **Quer colocar no ar agora mesmo?** Siga o **[Guia Definitivo de Deploy no Google Cloud Run (US$ 0,00/mês)](docs/CLOUD_DEPLOY.md)**.

---

## O que muda na Edição Cloud

| Recurso | Edição Desktop (`v1.0.0-desktop`) | Edição Cloud (`minhas_financas_cloud`) |
|---|---|---|
| **Hospedagem e Custo** | Local no PC / Termux | **Google Cloud Run** (`min-instances=0`, `max-instances=1`, `512Mi`) — **US$ 0/mês** |
| **Banco de Dados** | SQLite local (`WAL`) | **PostgreSQL** (`DATABASE_URL` no Neon/Supabase) com fallback automático para SQLite em dev |
| **Comprovantes e Backups** | Disco local (`data/`) + `rclone` | **Google Cloud Storage** (`5 GB` grátis via ADC) + backups portáteis JSON (sobrevivem ao scale-to-zero) |
| **Autenticação e Segurança** | Single-user local sem login | **Sessão Django** (`HttpOnly` + `Secure` + `SameSite=Lax` + CSRF), login obrigatório e troca de senha em *Configurações → Segurança* |
| **PWA no Android / PC** | Wi-Fi LAN (`chrome://flags`) ou Termux | **HTTPS nativo da Google** — instalar em 1 toque de qualquer rede (4G/5G/Wi-Fi) |
| **Migração do Desktop** | Exportação `.zip` SQLite | **Importação direta do `.zip` Desktop → PostgreSQL + GCS** em 1 clique pela UI ou CLI |

---

## Funcionalidades de Domínio

Todas as funcionalidades completas da edição `v1.0.0-desktop` foram preservadas e portadas para PostgreSQL + Cloud Storage:

- **Multi-perfil isolado (`X-Profile-Id`):** inicia pronto no perfil `"Pessoal"` e permite alternar ou criar múltiplos perfis independentes.
- **Contas Bancárias e Carteiras:** saldo inicial, atual e previsto; transferências (neutras, valor poupado e resgates conforme `include_in_balance`); ajuste de saldo e arquivamento.
- **Lançamentos e Extrato:** receitas, despesas e transferências com **3 datas** (Lançamento, Vencimento e Efetivação), efetivação rápida e em lote, notas e anexos/comprovantes de até 10 MB persistidos no **GCS** (ou disco local em dev).
- **Recorrências (Fixas e Parceladas):** parcelamento com parcela inicial `>= 1`, recorrências fixas sob demanda e edição/exclusão nos escopos `only_this`, `this_and_future` e `all`.
- **Cartões de Crédito e Faturas:** fechamento por dias antes do vencimento (`days_before_due`) ou dia fixo (`fixed_day`), limite em aberto e disponível (inclusive negativo), pagamento integral/parcial/múltiplas contas, crédito excedente (`carryover_credit_cents`) e reabertura atômica de fatura.
- **Orçamentos:** abas de Despesas e Receitas, escopos Geral/Categoria/Subcategoria + filtros de Tags e Cartões, histórico mensal de limites, alertas visuais e marcador temporal **"Hoje"**.
- **Dashboard, Gráficos e Relatórios Avançados:** KPIs comparativos contra o mês anterior, ranking de categorias, evolução diária/mensal com subcategorias, fluxo de caixa, drill-down (`Vertical`, `Horizontal`, `Donut`, `Lista`) e **Filtros Salvos**.
- **Backup Portátil & Migração Desktop:** gera snapshots `.zip` portáteis (`data.json` + `manifest.json` + `attachments/*`) no GCS e importa diretamente backups `.zip` gerados pelo **Minhas Finanças Desktop (SQLite)** com backup automático preventivo (`pre_restore_*.zip`).
- **Produtividade e UX:** tema Claro/Escuro persistente, layout responsivo mobile/desktop, PWA instalável, paleta de comandos (`Ctrl+K`) e atalhos de teclado globais.

---

## Stack Tecnológica

| Camada | Tecnologias |
|---|---|
| **Backend & API** | Python 3.13, Django 5.1+, Django Ninja 1.3+, `psycopg[binary]`, `dj-database-url`, `google-cloud-storage`, `python-decouple` |
| **Runtime Cloud & HTTP** | Docker multi-stage (`node:22-alpine` → `python:3.13-slim`), Gunicorn (`1 worker × 4 threads`), WhiteNoise (assets SPA + PWA) |
| **Infraestrutura Alvo ($0/mês)** | Google Cloud Run (`us-central1`, `512Mi`), Neon/Supabase PostgreSQL Free, Google Cloud Storage Free (`5 GB`) |
| **Frontend & PWA** | React 19, TypeScript (strict), Vite 6, Tailwind CSS v4, TanStack Query, React Router 7, Recharts, Lucide Icons, Web App Manifest |
| **Qualidade & Automação** | Poetry, Ruff (`line-length = 79`, aspas simples), Taskipy, Pytest + Pytest-Django + Pytest-Cov |

---

## Deploy na Nuvem (Google Cloud Run — US$ 0,00/mês)

O guia completo — cobrindo criação do PostgreSQL no Neon, alerta de orçamento de US$ 1/mês no GCP, bucket GCS em `us-central1`, deploy em 1 comando, instalação do PWA no Android e migração dos seus dados do Desktop — está em:

- **[docs/CLOUD_DEPLOY.md](docs/CLOUD_DEPLOY.md)**

Resumo dos 3 passos principais:

1. **Crie o PostgreSQL gratuito no Neon** e copie a `DATABASE_URL` (`postgresql://...?sslmode=require`).
2. **Crie o bucket GCS em `us-central1`** e dê `roles/storage.objectAdmin` à *Service Account* do Cloud Run.
3. **Execute o deploy direto do código-fonte:**

   ```bash
   gcloud run deploy minhas-financas \
     --source . \
     --region us-central1 \
     --min-instances 0 \
     --max-instances 1 \
     --memory 512Mi \
     --cpu 1 \
     --concurrency 20 \
     --allow-unauthenticated \
     --set-env-vars "DEBUG=False,AUTH_REQUIRED=True,DATABASE_URL=${DATABASE_URL},GCS_BUCKET_NAME=${BUCKET_NAME},SECRET_KEY=${SECRET_KEY},ALLOWED_HOSTS=.run.app,CSRF_TRUSTED_ORIGINS=https://*.run.app,ADMIN_USERNAME=lucas,ADMIN_PASSWORD=SUA_SENHA_FORTE"
   ```

> **Pós-deploy:** após confirmar o primeiro login, remova `ADMIN_PASSWORD` das variáveis de ambiente do Cloud Run (`gcloud run services update minhas-financas --region us-central1 --remove-env-vars ADMIN_PASSWORD`) e gerencie futuras trocas de senha pela tela **Configurações → Segurança**.

---

## Segurança e Autenticação

- **Sessão segura do Django (`CloudSessionAuth`):** protege globalmente todos os endpoints `/api/v1/*` (mantendo apenas `/api/v1/health` e `/api/v1/auth/*` acessíveis antes do login).
- **Cookies endurecidos:** `SESSION_COOKIE_HTTPONLY=True`, `SESSION_COOKIE_SAMESITE='Lax'`, `CSRF_COOKIE_SAMESITE='Lax'`, `SESSION_COOKIE_SECURE=True` e `CSRF_COOKIE_SECURE=True` automaticamente quando `DEBUG=False`, com suporte ao proxy TLS do Cloud Run (`SECURE_PROXY_SSL_HEADER`).
- **Proteção CSRF ponta a ponta:** o frontend envia `credentials: 'same-origin'` e anexa automaticamente o header `X-CSRFToken` em todas as mutações (`POST`, `PUT`, `PATCH`, `DELETE`).
- **Contêiner não-root:** a imagem Docker roda como usuário dedicado `appuser`, sem privilégios de `root`.
- **Sem chaves JSON de serviço:** a integração com o Google Cloud Storage utiliza **Application Default Credentials (ADC)** nativo do Cloud Run.
- **Bootstrap seguro:** `entrypoint.sh` executa `migrate --noinput` e `ensure_admin` (idempotente — sai silenciosamente se `ADMIN_USERNAME`/`ADMIN_PASSWORD` não estiverem definidas).

Veja todas as variáveis suportadas em [`.env.example`](.env.example) e na tabela de referência em [docs/CLOUD_DEPLOY.md](docs/CLOUD_DEPLOY.md).

---

## Execução Local com Docker

Para validar a imagem de produção localmente (build multi-stage + Gunicorn + WhiteNoise):

```bash
# 1. Compilar a imagem
docker build -t minhas-financas-cloud:local .

# 2. Subir em http://127.0.0.1:8080 (SQLite local dentro do contêiner)
docker run --rm -p 8080:8080 \
  -e DEBUG=False \
  -e AUTH_REQUIRED=True \
  -e SECRET_KEY=dev-docker-secret-key-local \
  -e ALLOWED_HOSTS=localhost,127.0.0.1 \
  -e CSRF_TRUSTED_ORIGINS=http://localhost:8080,http://127.0.0.1:8080 \
  -e SESSION_COOKIE_SECURE=False \
  -e CSRF_COOKIE_SECURE=False \
  -e ADMIN_USERNAME=admin \
  -e ADMIN_PASSWORD=admin1234 \
  minhas-financas-cloud:local
```

Acesse `http://127.0.0.1:8080` e faça login com `admin` / `admin1234`.

---

## Execução em Desenvolvimento Local (sem Docker)

### Pré-requisitos

- **Python** `3.12`–`3.14` + **Poetry** `>= 1.9`
- **Node.js** `>= 20` + **npm**

### Passo a passo

1. **Instalar dependências:**

   ```bash
   poetry install
   npm --prefix frontend install
   ```

2. **Configurar variáveis de ambiente locais:**

   ```bash
   cp .env.example .env
   ```

   *(Sem `DATABASE_URL` e `GCS_BUCKET_NAME`, o projeto usa automaticamente SQLite em `data/db.sqlite3` e anexos em `data/attachments/`.)*

3. **Aplicar migrações e criar usuário inicial:**

   ```bash
   poetry run task migrate
   ADMIN_USERNAME=admin ADMIN_PASSWORD=admin1234 poetry run python backend/manage.py ensure_admin
   ```

   *(Opcional)* Popular dados de demonstração realistas:

   ```bash
   poetry run task seed-demo
   ```

4. **Terminal 1 — Backend Django (porta `8000`):**

   ```bash
   poetry run task dev-backend
   ```

   - API: `http://127.0.0.1:8000/api/v1/`
   - OpenAPI / Swagger: `http://127.0.0.1:8000/api/v1/docs`

5. **Terminal 2 — Frontend Vite com HMR (porta `5173`):**

   ```bash
   npm --prefix frontend run dev
   ```

   - Interface: `http://localhost:5173`

---

## Migração de Dados do Desktop (`v1.0.0-desktop`) para a Nuvem

1. No **Minhas Finanças Desktop**, acesse **Configurações → Backup e Restauração → Baixar Backup (.zip)**.
2. No **Minhas Finanças Cloud**, faça login e acesse **Configurações → Backup e Restauração → Restaurar de arquivo (.zip)**.
3. Selecione o `.zip` baixado do Desktop: todos os perfis, contas, cartões, faturas, lançamentos, orçamentos e comprovantes serão migrados automaticamente para o PostgreSQL e o Google Cloud Storage.

Também disponível via CLI:

```bash
poetry run python backend/manage.py import_desktop_backup /caminho/para/backup_desktop.zip
```

---

## Tasks Taskipy e Qualidade

### Backend (`poetry run task <comando>`)

| Task | Comando | Descrição |
|---|---|---|
| `dev-backend` | `python backend/manage.py runserver 127.0.0.1:8000` | Servidor Django de desenvolvimento |
| `migrate` | `python backend/manage.py migrate` | Aplica migrações no banco configurado (`DATABASE_URL` ou SQLite) |
| `makemigrations` | `python backend/manage.py makemigrations` | Gera novas migrações dos apps Django |
| `seed-demo` | `python backend/manage.py seed_demo` | Popula base de demonstração |
| `build-frontend` | `npm --prefix frontend run build` | Compila o frontend React em `frontend/dist/` |
| `lint` | `ruff check backend desktop.py && ruff format --check backend desktop.py` | Verifica lint e formatação Python (Ruff) |
| `format` | `ruff check --fix backend desktop.py && ruff format backend desktop.py` | Formata e corrige imports com Ruff |
| `test` | `pytest --cov=backend/apps --cov=backend/core --cov-report=term-missing -vv` | Executa suíte Pytest com cobertura |

### Frontend (`npm --prefix frontend run <script>`)

```bash
npm --prefix frontend run dev        # Servidor Vite (HMR)
npm --prefix frontend run typecheck  # Checagem TypeScript strict (tsc --noEmit)
npm --prefix frontend run build      # Build de produção em frontend/dist/
```

### Gate completo antes de publicar

```bash
poetry run task lint
poetry run task test
npm --prefix frontend run typecheck
npm --prefix frontend run build
```

---

## Atalhos de Teclado Globais

Os atalhos são suspensos automaticamente quando o foco está em campos editáveis (`input`, `textarea`, `select`), exceto `Esc` e `Ctrl + Enter`:

| Atalho | Ação |
|---|---|
| `N` | Novo lançamento (**Despesa**) |
| `Shift + I` | Novo lançamento (**Receita**) |
| `Shift + T` | Nova **Transferência** |
| `Shift + C` | Nova **Despesa no Cartão de Crédito** |
| `[` ou `Alt + ←` | Navegar para o **mês anterior** |
| `]` ou `Alt + →` | Navegar para o **próximo mês** |
| `T` | Voltar para o **mês atual (Hoje)** |
| `Ctrl + K` (ou `Cmd + K`) | Abrir **Paleta de Comandos** |
| `/` | Focar na **busca rápida** |
| `?` | Abrir referência de **Atalhos de Teclado** |
| `G` depois `D` / `A` / `L` / `C` / `B` / `R` | Ir para Dashboard / Contas / Lançamentos / Cartões / Orçamentos / Relatórios |
| `Ctrl + Enter` | Salvar formulário/modal aberto |
| `Esc` | Fechar modal, drawer, paleta ou limpar busca |

---

## Documentação Técnica

- **[CLOUD_DEPLOY — Guia Definitivo de Deploy no Google Cloud Run ($0/mês)](docs/CLOUD_DEPLOY.md)**
- [PRD — Requisitos do Produto e Regras de Negócio](docs/PRD.md)
- [DATABASE — Modelagem Relacional, Índices e Queries](docs/DATABASE.md)
- [API_CONTRACT — Contrato da API REST (Django Ninja)](docs/API_CONTRACT.md)
- [SPRINTS — Plano de Execução Incremental](docs/SPRINTS.md)
