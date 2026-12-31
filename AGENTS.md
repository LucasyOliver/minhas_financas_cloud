# AGENTS.md — Minhas Finanças Cloud

Contexto técnico, arquitetura, convenções e fluxo de entrega do repositório **`minhas_financas_cloud`** (`https://github.com/LucasyOliver/minhas_financas_cloud.git`), para orientar agentes e novas sessões sem necessidade de recapitular o histórico do projeto.

> **Regra de isolamento:** Nunca editar, apagar ou tocar no repositório irmão `/home/lucas/projetos/django/minhas_financas_desktop` (edição desktop congelada em `v1.0.0-desktop`, contendo o banco SQLite local do usuário).

---

## 1. Stack & Overrides Explícitos sobre o Vault Padrão

Este projeto segue as diretrizes globais de engenharia de Lucas (Obsidian Vault: modularização por domínio, `on_delete=models.PROTECT`, Clients OOP em `services/`, `python-decouple`, Poetry, Ruff, Taskipy, Pytest), com **3 overrides explícitos do projeto**:

1. **API com Django Ninja (NÃO DRF / NÃO SimpleJWT):**
   - Backend em **Django 5.1 + Django Ninja** sob `/api/v1/` com schemas Pydantic (`ninja.Schema`) e `from ninja import Status` (`return Status(201, obj)` / `Status(204, None)`).
   - Autenticação pessoal por **Sessão Segura do Django** (`CloudSessionAuth` em `backend/core/auth.py`): cookies `HttpOnly` + `Secure` (prod) + `SameSite=Lax`, **CSRF obrigatório em 100% das mutações** (inclusive `/auth/login` e `/auth/logout` via `@decorate_view(csrf_protect)`). Todas as rotas `/api/v1/*` exigem sessão (`401 UNAUTHORIZED`), exceto `/api/v1/health` e `/api/v1/auth/{csrf,me,login,logout}`.
2. **Valores monetários sempre em centavos inteiros (`BigIntegerField` / `INTEGER`):**
   - Proibido usar `FloatField` para dinheiro. Taxas percentuais/juros/CET são armazenadas em **basis points inteiros** (`PositiveIntegerField` `*_bps`, onde `100 bps = 1,00%`).
3. **Portabilidade dupla SQLite (local/testes) + PostgreSQL (produção Neon):**
   - SQLite é usado nos testes (`pytest`) e fallback local (`DATABASE_PATH`).
   - Produção usa **Neon PostgreSQL** via `DATABASE_URL` (`psycopg 3` + `dj-database-url`).
   - **Regra obrigatória de SQL portátil:** toda query SQL crua ou CTE deve rodar igualmente em SQLite e PostgreSQL (usar `= TRUE`/`= FALSE`, nunca `= 1`/`= 0`; usar `CASE WHEN ... > 0 THEN ... ELSE 0 END`, nunca `MAX(0, ...)`).

---

## 2. Arquitetura Atual do Repositório

### Backend (`backend/`)
- **Core (`backend/core/`):** `settings.py` (`python-decouple`, `DATABASE_URL`, `GCS_BUCKET_NAME`, `AWESOMEAPI_API_KEY`, WhiteNoise + SPA middleware), `auth.py`, `api.py`, `context.py` (`X-Profile-Id`), `exceptions.py` (`DomainError`).
- **Apps de Domínio (`backend/apps/`):**
  - `authentication`: sessão, CSRF, login/logout, troca de senha, comando `ensure_admin`.
  - `profiles`: multi-perfil (`X-Profile-Id`), `preferences_json` (`balance_config`, `privacy_mode_default`, `show_percentages_in_privacy`, `dashboard_layout`), `seed_demo`.
  - `accounts`: contas bancárias (`include_in_balance`, `is_default`, `display_order`, reordenação `PATCH /accounts/reorder`, ajuste de saldo, transferências).
  - `categories`: categorias (árvore 2 níveis, suporte a emojis + ícones Lucide, `monthly_total_cents` opcional via `?year=&month=`) e `Tag` (incluindo `POST /tags/{id}/archive`).
  - `transactions`: lançamentos (`income`, `expense`, `transfer`), 3 datas (`date_transaction`, `date_due`, `date_effective`), `ignore_in_totals`, recorrências fixas (`RecurrenceRule` + `RecurrenceException`) e parceladas (`start_installment..total_installments`), anexos (GCS/local), efetivação inline/lote, `batch-update`, `batch-delete`.
  - `cards`: cartões de crédito (`days_before_due` / `fixed_day`), faturas mensais (`CardInvoice`, `carryover_credit_cents`, fechar/reabrir), pagamentos parciais/múltiplos (`InvoicePayment`, nunca contados como despesa duplicada).
  - `budgets`: orçamentos mensais/personalizados, `BudgetLimitHistory`, tags/cartões M2M, 6 flags avançadas (`is_percentage_of_income`/`percentage_of_income_bps`, `alert_enabled`, `include_in_forecast`, `show_on_dashboard`, `include_ignored_transactions`, `ignore_in_breakdown`), `color`/`icon`, `POST /budgets/{id}/restore`.
  - `goals`: objetivos/metas (`Goal` + `GoalContribution`), `Ideal por mês`, `faltam X dias`, depósitos/resgates com opção de gerar transação/transferência vinculada.
  - `loans`: empréstimos (`Loan` + `LoanPayment`), direção `lent`/`borrowed`, CET mensal/anual + Tabela Price, `start_installment`, materialização de parcelas reais em `Transaction` sob categoria especial `Empréstimos 🤝` com sincronia bidirecional sem dupla contagem.
  - `notes`: notas financeiras avulsas (`FinancialNote`, cor, fixar no topo, lembrete, arquivar).
  - `market`: indicadores BCB SGS (`BcbSgsClient`) e cotações (`MarketQuotesClient`: `USD`, `EUR`, `BTC` via AwesomeAPI com header `x-api-key` + `IBOV` via Yahoo Finance) com **isolamento total de falhas por ativo** e cache DB (`MarketCacheEntry`).
  - `reports`: `GET /dashboard` (Hero + Sparkline, 6/4 KPIs, `savings_summary`, `cards_totals`, `expense_insights`, `goals_summary`, `cash_flow` consolidado vs. previsto), `GET /dashboard/balance-breakdown`, `GET /analytics/overview`, `GET /analytics/projection` (100% read-only, 6/12/24m), `POST /reports/query` (com `compare_previous_period`) e `POST /reports/export` (CSV UTF-8 BOM com proteção contra Formula Injection).
  - `backups`: backup/restore portátil JSON + importador de `.zip` SQLite do Desktop + armazenamento GCS (via ADC) e sync local/rclone.

> **Checklist obrigatório ao criar um novo módulo de domínio (novo App Django):**
> 1. Isolar todos os registros por `profile = ForeignKey('profiles.Profile', on_delete=models.PROTECT)`.
> 2. Usar `BigIntegerField` para valores em centavos e `on_delete=models.PROTECT` em FKs de negócio.
> 3. Registrar em `INSTALLED_APPS` (`backend/core/settings.py`) e montar router em `backend/core/api.py`.
> 4. Se o model armazenar dados do usuário, adicioná-lo na ordem topológica de `DOMAIN_MODELS` em `backend/apps/backups/importer.py` (com fallback seguro para backups legados) e em `_clear_profile_data` no `seed_demo.py`.
> 5. Configurar `list_select_related` no `admin.py` e evitar N+1 queries (manter `test_performance_benchmark_10k_transactions` e auditorias N+1 verdes).
> 6. Para integrações HTTP externas, encapsular em Client OOP dentro de `services/` com atributos privados `self.__*`, timeout explícito e testes 100% offline com mocks (ADR-006).

### Frontend (`frontend/`)
- **Stack:** React 19 + TypeScript 5.7 + Vite + Tailwind CSS v4 (`@custom-variant dark`) + TanStack Query 5 + Recharts + Lucide Icons + `@fontsource/inter` (fonte local, **zero CDNs externas**).
- **Design System Flat Layered (Light & Dark Mode):**
  - Tokens semânticos em `frontend/src/index.css`: `--surface-canvas`, `--surface-card`, `--surface-subcard`, `--border-hairline`, `--text-secondary`, `.mf-shimmer`, `.mf-money-reveal`, `@media print`.
  - Primitivos obrigatórios: `Card` / `SubCard` (`components/ui/card.tsx`), `<MoneyValue />` e `formatMoneyMasked` (`components/shared/MoneyValue.tsx`), `<EmptyState />` (`components/shared/EmptyState.tsx`), `<PageHeaderAccent />` + `getDomainTheme` (`lib/domainTheme.ts`), `<CircularProgressRing />`, `<ScrollToTopButton />`, `<InstitutionBadge />`, `CategoryIcon` (suporta emojis e Lucide).
  - **Modo Privado (`Shift+P`):** todo valor monetário exibido na UI (cards, tabelas, tooltips, eixos de gráfico, `<option>` e `title`/`aria-label`) **DEVE** usar `<MoneyValue />` ou `formatMoneyMasked(..., privacyMode)`. Percentuais devem respeitar `showPercentagesInPrivacy` (inclusive `aria-valuenow={hidePercent ? undefined : ...}`).
  - **Porcentagens & Recharts:** sempre formatar com vírgula `pt-BR` (`formatPercentBR` em `lib/currency.ts`). Em `<Pie>` do Recharts, **nunca** passar chave `percent` em escala `0..100` nos dados da fatia (usar `sharePercent` para evitar colisão com `percent` `0..1` do Recharts).
  - **Dropdowns `<select>` no Modo Escuro:** todo `<select>` deve incluir `dark:bg-slate-900 dark:text-slate-100 dark:[color-scheme:dark]` (complementando as regras globais em `index.css`).
  - **Calculadora Rápida (`Shift+K`):** nunca usar `eval()` ou `new Function()`.
  - **Preservar diferenciais existentes:** Sidebar colapsável, `CommandPalette` (`Ctrl+K`), atalhos de teclado (`useKeyboardShortcuts.ts`, `ShortcutsModal.tsx`), **Waffle Plot 10×10** (`RecurrenceWaffleChart.tsx`), **Squarified Treemap** (`CategoryExpenseTreemap.tsx`), **Projeção 12m** (`BalanceProjectionTab.tsx`), emojis em categorias e `manualChunks` em `frontend/vite.config.ts` (manter todos os chunks `< 500 kB`, 0 warnings no build).
  - Ao adicionar novas rotas principais, registrá-las em `App.tsx`, `Sidebar.tsx`, `CommandPalette.tsx` e `RESUMABLE_PATHS` em `AppShell.tsx`.

---

## 3. Infraestrutura & Deploy de Produção (US$ 0,00/mês)

- **GitHub:** `https://github.com/LucasyOliver/minhas_financas_cloud.git` (branch `main`).
- **Banco de Dados (Produção):** Neon PostgreSQL — projeto `wild-dew-35739803` (org `org-frosty-scene-97665209`, branch `production`, vinculado localmente via `.neon` e `.env.local`).
- **GCP / Cloud Run:**
  - Projeto GCP: `minhas-financas-cloud-3048` | Região: `us-central1`
  - Serviço Cloud Run: `minhas-financas` (`--min-instances 0 --max-instances 1 --memory 512Mi --cpu 1 --concurrency 20 --allow-unauthenticated`)
  - URL HTTPS: `https://minhas-financas-jtdqwebcjq-uc.a.run.app`
  - Bucket GCS (ADC nativo, sem chave JSON): `minhas-financas-files-minhas-financas-cloud-3048` (`us-central1`)
  - `entrypoint.sh` executa `migrate --noinput`, `ensure_admin` e `gunicorn` automaticamente no boot.
- **Regras críticas de segurança no deploy:**
  - **Nunca** imprimir, logar ou commitar `.env`, `.env.local`, `.neon`, `DATABASE_URL`, `SECRET_KEY` ou `AWESOMEAPI_API_KEY`.
  - **Nunca** passar `--set-env-vars` no `gcloud run deploy` de rotina (para preservar as 8 env vars já configuradas em produção: `DEBUG`, `AUTH_REQUIRED`, `DATABASE_URL`, `GCS_BUCKET_NAME`, `SECRET_KEY`, `ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS`, `AWESOMEAPI_API_KEY`). Para adicionar/atualizar uma variável pontual, usar `gcloud run services update --update-env-vars`.
  - Manter `referencias-ui/` e `GAP_VIDEO_REFINAMENTO.md` fora do build (`.dockerignore`) e `referencias-ui/` fora do Git (`.gitignore`).

```bash
# Comando padrão de redeploy em produção (preserva env vars existentes):
gcloud config set project minhas-financas-cloud-3048
gcloud run deploy minhas-financas \
  --source . \
  --region us-central1 \
  --min-instances 0 \
  --max-instances 1 \
  --memory 512Mi \
  --cpu 1 \
  --concurrency 20 \
  --allow-unauthenticated
```

---

## 4. Fluxo de Trabalho Preferido & Checklist de 5 Gates

- **Execução controlada:** desenvolver em etapas pequenas e incrementais (Backend → Frontend → QA/Verificação), validando os 5 gates antes de commitar/avançar (ou fazer deploy quando solicitado).
- **Checklist obrigatório antes de considerar qualquer etapa pronta:**

```bash
# 1. Lint e formatação Python (Ruff: line-length=79, aspas simples, E/F/I)
poetry run task lint

# 2. Suíte completa Pytest + cobertura (base atual: 135 testes, ~94% cobertura)
poetry run task test

# 3. Verificar se não há migrations pendentes
poetry run python backend/manage.py makemigrations --check --dry-run

# 4. Typecheck TypeScript (0 erros)
npm --prefix frontend run typecheck

# 5. Build de produção Vite (0 erros, 0 warnings, chunks < 500 kB)
npm --prefix frontend run build
```

- **Documentação de referência no repositório:** `docs/PRD.md`, `docs/DATABASE.md`, `docs/API_CONTRACT.md`, `docs/CLOUD_DEPLOY.md`, `GAP_VIDEO_REFINAMENTO.md`.
