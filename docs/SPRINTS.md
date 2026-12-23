# SPRINTS — Plano de Execução Incremental para Antigravity Swarm

> **Estratégia:** 5 Sprints incrementais, testáveis e entregáveis de ponta a ponta.  
> **Paralelização sem Conflitos:** Cada Sprint é dividida em **Waves** (ondas) e **Trilhas Paralelas** (`Backend`, `Frontend`, `QA / Desktop`), com **isolamento estrito de diretórios/arquivos**. Nenhum agente paralelo edita o mesmo arquivo simultaneamente.

---

## 0. Regras Globais de Posse de Arquivos (Swarm File Ownership)

| Trilha / Agente | Escopo Exclusivo de Escrita | Proibido Alterar Durante Wave Paralela |
|---|---|---|
| **Setup / Integrator** *(Wave 0 e Wave Final)* | `pyproject.toml`, `.env.example`, `backend/core/*`, `frontend/package.json`, `frontend/src/App.tsx`, `frontend/src/api/client.ts` | Código interno de apps já alocados a outros agentes |
| **Backend Domain A / B** | `backend/apps/<dominio_designado>/*` (models, services, schemas, api, admin, migrations) | `frontend/*`, `backend/tests/*`, outros `backend/apps/*` |
| **Frontend UI / Pages** | `frontend/src/pages/<pagina>/*`, `frontend/src/components/<dominio>/*`, `frontend/src/hooks/use<Dominio>.ts`, `frontend/src/types/<dominio>.ts` | `backend/*`, `desktop.py` |
| **QA & Desktop** | `backend/tests/test_<dominio>.py`, `backend/tests/conftest.py`, `desktop.py` | `backend/apps/*`, `frontend/src/*` |

### Comandos Oficiais de Verificação (Gate de Toda Sprint)
```bash
# Backend Lint + Format Check + Tests + Coverage
poetry run task lint
poetry run task test

# Frontend Typecheck + Production Build
npm --prefix frontend run typecheck
npm --prefix frontend run build
```

---

## SPRINT 1 — Fundação, Shell Desktop, Perfis, Contas, Categorias e Tags

**Objetivo:** Subir a espinha dorsal do projeto (Django + Django Ninja + SQLite WAL + React/Vite/Tailwind/Shadcn), o shell desktop (sidebar recolhível, topbar, seletor de mês e perfil, tema claro/escuro, atalhos globais) e o CRUD funcional de **Perfis, Contas, Categorias/Subcategorias e Tags**.

### Execução em Waves

#### Wave 0 — Bootstrap em Série (1 Agente Integrator)
- Configurar `pyproject.toml` (Poetry, Django, django-ninja, whitenoise, waitress, pywebview; dev: ruff `line-length=79`, `quote-style='single'`, taskipy, pytest, pytest-django, pytest-cov).
- Criar `backend/core/` (`settings.py`, `urls.py`, `wsgi.py`, `api.py` com `NinjaAPI`, `db_signals.py` com PRAGMAs `WAL` e `foreign_keys=ON`, endpoint `GET /api/v1/health`).
- Criar scaffold `frontend/` (Vite + React + TypeScript strict + Tailwind + Shadcn/UI base + TanStack Query + Lucide Icons + `src/api/client.ts` enviando header `X-Profile-Id` + `src/lib/currency.ts` para conversão centavos ↔ BRL).

#### Wave 1 — Trilhas Paralelas (Após Wave 0)
- **Agente BE-Core (`backend/apps/profiles/`, `backend/apps/accounts/`):**
  - Models `Profile` (migration com seed `"Pessoal"` default) e `Account` (`initial_balance_cents`, `include_in_balance`, `is_default`, `is_archived`, `on_delete=PROTECT`).
  - Services e routers Django Ninja de `/api/v1/profiles` e `/api/v1/accounts` (retornando saldos baseados em `initial_balance_cents` nesta sprint; agregações de transações serão acopladas na Sprint 2).
- **Agente BE-Catalog (`backend/apps/categories/`):**
  - Models `Category` (hierarquia 2 níveis com validação de profundidade e tipo) e `Tag`, seed opcional de categorias padrão BR (Alimentação, Moradia, Transporte, Lazer, Saúde, Salário, etc.).
  - Routers `/api/v1/categories` e `/api/v1/tags` (retornando `409` em tentativa de exclusão com vínculos).
- **Agente FE-Shell (`frontend/src/components/layout/`, `frontend/src/stores/`, `frontend/src/hooks/useKeyboardShortcuts.ts`):**
  - Sidebar fixa recolhível (itens MVP + itens Fase 2 em estado `"Em breve"`), Topbar com seletor `< Mês / Ano >`, seletor de Perfil (`Pessoal`), botão `+` rápido e toggle claro/escuro.
  - Hook global de atalhos de teclado (`[`, `]`, `T`, `G+D/A/L/C/B/R`, `N`, `Esc`).
- **Agente FE-Catalog (`frontend/src/pages/Accounts/`, `frontend/src/pages/Categories/`, `frontend/src/pages/Tags/`, `frontend/src/pages/Settings/`):**
  - Tela de **Contas** (`desktop4.png`) com tabela densa, pesquisa, barra flutuante de totais e Modal de criação/edição.
  - Tela de **Categorias** (árvore expansível Pai → Subcategoria + picker de ícone/cor), **Tags** e **Configurações** (gestão de Perfis).

#### Wave 2 — Integração & QA (Após Wave 1)
- **Integrator:** registrar routers em `backend/core/api.py` e rotas em `frontend/src/App.tsx`; rodar `makemigrations && migrate`.
- **Agente QA (`backend/tests/conftest.py`, `backend/tests/test_profiles_accounts_categories.py`):**
  - Testar PRAGMAs SQLite (`WAL`, `foreign_keys=ON`), seed `"Pessoal"`, isolamento entre perfis, bloqueio de subcategoria nível 3 e `409` por `PROTECT`.

### Critérios de Aceite & DoD (Sprint 1)
- [ ] App abre direto no perfil `"Pessoal"` sem tela de login; permite criar/alternar entre múltiplos perfis.
- [ ] CRUD completo de Contas, Categorias (2 níveis) e Tags funcional na UI desktop.
- [ ] Sidebar recolhe/expande, tema claro/escuro persiste em `localStorage`, atalhos `[` `]` `T` e `G+...` funcionam.
- [ ] **CLI Gate:** `poetry run task lint`, `poetry run task test`, `npm --prefix frontend run typecheck`, `npm --prefix frontend run build` passam com exit code `0`.

---

## SPRINT 2 — Lançamentos (Extrato), Transferências, Recorrências, Anexos e Motor de Saldos

**Objetivo:** Implementar o coração financeiro: **Lançamentos** (3 datas, notas, anexo local), **Transferências** (com regra de `include_in_balance`), **Parcelamentos** (inclusive parcela inicial > 1), **Recorrências Fixas** (materialização lazy + edição/exclusão `only_this`, `this_and_future`, `all`) e o **cálculo real de Saldo Inicial / Atual / Previsto** na tela de Contas.

### Dependências
- Depende da conclusão da Sprint 1 (`Profile`, `Account`, `Category`, `Tag`).

### Execução em Waves

#### Wave 1 — Trilhas Paralelas
- **Agente BE-Transactions (`backend/apps/transactions/`):**
  - Models `RecurrenceRule`, `RecurrenceException`, `Transaction` (com CHECK constraints e índices de `DATABASE.md`) e `TransactionTag`.
  - Services:
    - `RecurrenceMaterializerService.ensure_materialized(profile_id, up_to_date)` (idempotente via índice único `(recurrence_rule_id, occurrence_date)`).
    - `TransactionService` (criação de `variable`, `transfer`, `installment` com `start_installment >= 1`, `fixed`; edição/exclusão nos 3 escopos `only_this`, `this_and_future`, `all`; efetivação individual e em lote).
    - `AttachmentService` (upload seguro em `data/attachments/<profile_id>/<YYYY>/<MM>/`, validação de extensão/tamanho 10 MB, remoção do disco).
  - Router `/api/v1/transactions` completo conforme `API_CONTRACT.md`.
- **Agente BE-Balances (`backend/apps/accounts/services.py`):**
  - Implementar a query real de saldo mensal por conta (`DATABASE.md §5.1`): `opening_balance_cents`, `income_cents`, `expense_cents`, `transfer_in_cents`, `transfer_out_cents`, `current_balance_cents`, `projected_balance_cents` e classificação de transferências (`saved_cents`, `withdrawal_cents`, `neutral_transfer_cents`).
  - Implementar endpoint `POST /api/v1/accounts/{id}/adjust-balance`.
- **Agente FE-Transactions (`frontend/src/pages/Transactions/`, `frontend/src/components/transactions/`, `frontend/src/hooks/useTransactions.ts`):**
  - Tela de **Extrato / Lançamentos** com barra de filtros inline, seleção em lote, clique rápido de efetivação, badge de parcela (`3/12`), indicador de anexo e rodapé de resumo.
  - **Drawer / Modal Rápido de Lançamento** acionado pelo botão `+` e atalhos `N`, `Shift+I`, `Shift+T` (formulário com abas Despesa / Receita / Transferência, 3 datas, toggle Efetivada, configuração de Fixa/Parcelada, Tags, Notas e Upload/Preview de comprovante).
  - Dialog de confirmação de escopo (`Somente esta`, `Esta e as próximas`, `Todas`) ao editar/excluir recorrências.

#### Wave 2 — Integração & QA
- **Integrator:** registrar router `transactions` em `backend/core/api.py`, conectar `AccountSummary` com os dados reais e ligar o botão `+` global da Topbar ao Modal Rápido.
- **Agente QA (`backend/tests/test_transactions_and_balances.py`):**
  - Testes rigorosos de:
    - Saldo Atual vs. Saldo Previsto com lançamentos pendentes e vencidos de meses anteriores.
    - Transferências neutras vs. Valor Poupado (`True → False`) vs. Retirada (`False → True`) nunca poluindo receitas/despesas.
    - Parcelamento iniciando na parcela `3/12` e arredondamento exato de centavos sem perda.
    - Materialização lazy de despesa fixa ao navegar 3 meses à frente + override de 1 mês (`only_this`) + exclusão com `RecurrenceException` + alteração `this_and_future` preservando passado.
    - Upload, download e exclusão de anexo local.

### Critérios de Aceite & DoD (Sprint 2)
- [ ] Lançamento de receita, despesa e transferência atualiza imediatamente Saldo Atual, Saldo Previsto e colunas `Transf. cred.`/`Transf. deb.` em Contas (`desktop4.png`).
- [ ] Despesa fixa aparece automaticamente ao avançar meses; editar 1 ocorrência não altera meses anteriores nem futuros.
- [ ] Comprovante PDF/imagem pode ser anexado, visualizado e removido com segurança.
- [ ] **CLI Gate:** `lint`, `test`, `typecheck`, `build` verdes; cobertura dos services financeiros >= 85%.

---

## SPRINT 3 — Cartões de Crédito, Faturas, Pagamento Parcial e Reabertura

**Objetivo:** Entregar a gestão completa de **Cartões de Crédito e Faturas** fiel a `desktop2.png`: regras de fechamento (`days_before_due` e `fixed_day`, corte no dia exato indo para próxima fatura), parcelas no cartão, limite em aberto/disponível (incluindo negativo), pagamento integral/parcial/múltiplas contas/excedente com `carryover_credit_cents` e **Reabrir fatura**.

### Dependências
- Depende da conclusão da Sprint 2 (`Transaction`, `Account`, `RecurrenceRule`).

### Execução em Waves

#### Wave 1 — Trilhas Paralelas
- **Agente BE-Cards (`backend/apps/cards/`):**
  - Models `CreditCard`, `CardInvoice`, `InvoicePayment`.
  - Services:
    - `InvoiceAllocationService`: cálculo de `closing_date` e `due_date` em ambos os modos (`days_before_due` e `fixed_day`, tratando meses curtos como Fev/30 dias) e regra `purchase_date >= closing_date → próxima fatura`.
    - `InvoicePaymentService`: registrar pagamento parcial/integral/excedente (criando atomicamente `InvoicePayment` + transação `invoice_payment` na conta bancária escolhida, propagando excedente como `carryover_credit_cents` para a próxima fatura e atualizando status `open`/`partially_paid`/`paid`).
    - `InvoiceReopenService`: reabrir fatura atomicamente, estornando pagamentos, removendo transações `invoice_payment` e revertendo `carryover_credit_cents` propagado.
  - Router `/api/v1/cards` e `/api/v1/cards/invoices/...` conforme `API_CONTRACT.md`.
- **Agente FE-Cards (`frontend/src/pages/Cards/`, `frontend/src/components/cards/`, `frontend/src/hooks/useCards.ts`):**
  - Tela de **Cartões de Crédito** (`desktop2.png`): grid de cards em 3 colunas com bandeira, Limite, Em aberto, Limite disp. (vermelho se negativo), barra de progresso dupla (fatura atual vs. demais faturas), Conta vinculada, Fechamento, Vencimento, badge de status (`Aberta`/`Fechada`/`Parcial`/`Paga`), ações `+`, lista de lançamentos, `Registrar pagamento` e `Reabrir fatura`, mais barra flutuante de resumo no rodapé.
  - **Drawer/Página de Detalhe da Fatura** (lista de compras/parcelas, estornos, histórico de pagamentos parciais).
  - **Modal Registrar Pagamento** (seletor de conta bancária, valor pré-preenchido editável para pagamento parcial ou excedente, data e observação).
  - **Modal Cadastro/Edição de Cartão** (alternando campos `closing_days_before_due` vs. `closing_day`).

#### Wave 2 — Integração & QA
- **Integrator:**
  - Conectar `TransactionService` (Sprint 2) ao `InvoiceAllocationService` para compras/parcelas/fixas no cartão (preenchendo automaticamente `invoice_id` e `date_due = invoice.due_date`).
  - Acoplar `unpaid_invoices_by_account` no cálculo de `projected_balance_cents` em `backend/apps/accounts/services.py` (`DATABASE.md §5.1`).
  - Habilitar aba **Cartão de Crédito** e atalho `Shift+C` no Modal Rápido de Lançamento.
- **Agente QA (`backend/tests/test_cards_and_invoices.py`):**
  - Testar compra 1 dia antes do fechamento vs. no dia exato do fechamento (vai para próxima fatura) em `days_before_due` e `fixed_day` (incluindo virada de ano `25/12 → 20/01`).
  - Testar parcelamento 4x no cartão alocando 4 faturas consecutivas e impactando `open_amount_cents` e `available_limit_cents` (incluindo cenário de limite disponível negativo).
  - Testar 2 pagamentos parciais de contas diferentes + pagamento excedente gerando `carryover_credit_cents` na fatura seguinte + `Reabrir fatura` revertendo tudo atomicamente.
  - Garantir que `invoice_payment` reduz o saldo da conta bancária, NÃO entra como despesa em relatórios e NÃO causa dupla dedução no Saldo Previsto.

### Critérios de Aceite & DoD (Sprint 3)
- [ ] Cards de cartão replicam visualmente todas as métricas e estados de `desktop2.png` (incluindo barra dupla e limite negativo em vermelho).
- [ ] Pagamento parcial, pagamento excedente com crédito na fatura seguinte e Reabrir fatura funcionam com integridade contábil absoluta.
- [ ] **CLI Gate:** `lint`, `test`, `typecheck`, `build` verdes; cobertura de `apps/cards` >= 90%.

---

## SPRINT 4 — Orçamentos, Dashboard Consolidado, Gráficos e Relatórios Avançados

**Objetivo:** Entregar toda a camada analítica e de planejamento fiel a `desktop1.png`, `desktop3.png`, `desktop5.png`, `desktop6.png` e `desktop7.png`: **Orçamentos** (com histórico de limites e marcador "Hoje"), **Dashboard Consolidado**, **Gráficos** e **Relatórios Avançados com Filtros Salvos**.

### Dependências
- Depende da conclusão da Sprint 3 (todos os dados transacionais, contas, cartões e faturas consolidados).

### Execução em Waves

#### Wave 1 — Trilhas Paralelas
- **Agente BE-Budgets (`backend/apps/budgets/`):**
  - Models `Budget`, `BudgetLimitHistory`, `BudgetTag`, `BudgetCard`.
  - Services de avaliação mensal/custom (`DATABASE.md §5.4`), versionamento de limite por `effective_from_month`, arquivamento preservando histórico e cálculo do `today_marker_percent`.
  - Router `/api/v1/budgets`.
- **Agente BE-Reports (`backend/apps/reports/`):**
  - Model `SavedFilter`.
  - Services de agregação:
    - `DashboardService` (`GET /api/v1/dashboard` com KPIs + variação `% vs. mês anterior`, timeline de saldo, ranking top categorias, orçamentos, donut de recorrência, tabela de contas, fluxo de caixa e resumo de transferências poupadas/resgatadas).
    - `AnalyticsService` (`GET /api/v1/analytics/overview` e `/category-evolution` com granularidade diária/mensal e drill-down de subcategorias).
    - `ReportQueryService` (`POST /api/v1/reports/query` suportando todos os filtros de `desktop7.png`: `date_reference` `transaction`/`due`/`effective`, `include_pending`, `debit_only`, agrupamento, ordenação e séries).
  - Router `/api/v1/dashboard`, `/api/v1/analytics/*`, `/api/v1/reports/*`.
- **Agente FE-Budgets (`frontend/src/pages/Budgets/`, `frontend/src/hooks/useBudgets.ts`):**
  - Tela **Orçamentos** (`desktop5.png`): abas `Despesas` / `Receitas`, tabela com `Orçamento geral` fixo no topo, barra de utilização colorida (verde/âmbar alerta/vermelho excedido), modal de criação/edição com aviso claro de vigência (`A partir de MM/AAAA`) e ação para ver lançamentos do orçamento.
- **Agente FE-Dashboard (`frontend/src/pages/Dashboard/`, `frontend/src/components/dashboard/`, `frontend/src/hooks/useDashboard.ts`):**
  - Tela **Dashboard** (`desktop1.png`): Timeline Inicial/Atual/Previsto, Ranking categorias (Recharts horizontal), Card Orçamentos com linha vertical tracejada **"Hoje"**, 4 KPI Cards com badges `% vs. mês anterior`, Donut Despesas por recorrência (Fixas/Parceladas/Variáveis), Tabela Contas e Fluxo de Caixa.
- **Agente FE-AnalyticsReports (`frontend/src/pages/Analytics/`, `frontend/src/pages/Reports/`, `frontend/src/hooks/useReports.ts`):**
  - Tela **Gráficos** (`desktop3.png`): abas `Despesas`/`Receitas`/`Outros`, 4 cards interativos com Recharts (barras, área diária/mensal com seletor de categoria e toggle `Subcategorias`, donuts).
  - Tela **Relatório Detalhado** (`desktop6.png`): split tabela × gráfico alternável `Vertical` / `Horizontal` / `Donut` / `Lista`.
  - Tela **Filtros Avançados & Filtros Salvos** (`desktop7.png`): formulário completo de filtros + botão `Salvar` + aba `Filtros salvos` + botão `Assistente` com badge *"Em breve — Fase 2"*.

#### Wave 2 — Integração & QA
- **Integrator:** registrar routers `budgets` e `reports` em `backend/core/api.py`, conectar todas as rotas no `App.tsx`, integrar `include_in_forecast` dos orçamentos ao detalhe do Saldo Previsto no Dashboard e verificar drill-downs clicáveis entre Dashboard → Relatório Detalhado → Extrato.
- **Agente QA (`backend/tests/test_budgets_and_reports.py`):**
  - Testar alteração de limite de orçamento no mês `2026-06` sem alterar `2026-05`, arquivamento preservando passado, filtro por categoria pai agregando subcategorias, filtro por tags/cartões.
  - Testar `date_reference = transaction` vs. `due` vs. `effective` em compras parceladas de cartão de crédito e validar que `transfer` e `invoice_payment` jamais entram em relatórios de despesa.
  - Testar `SavedFilter` CRUD e `DashboardService` (incluindo mês anterior zerado sem divisão por zero).

### Critérios de Aceite & DoD (Sprint 4)
- [ ] Dashboard (`desktop1.png`), Gráficos (`desktop3.png`), Orçamentos (`desktop5.png`), Drill-down (`desktop6.png`) e Filtros Avançados/Salvos (`desktop7.png`) funcionam com dados reais e troca instantânea de mês/perfil.
- [ ] Alterar `Data de referência` (`Lançamento` vs. `Vencimento` vs. `Efetivação`) e `Considerar Previsto` reflete corretamente nos totais e gráficos.
- [ ] **CLI Gate:** `lint`, `test`, `typecheck`, `build` verdes.

---

## SPRINT 5 — Empacotamento Desktop (PyWebView + WhiteNoise), Polimento UX e Hardening

**Objetivo:** Fechar o ciclo de produção desktop local: empacotamento via **`desktop.py` (PyWebView + Waitress + WhiteNoise)**, polimento de acessibilidade/atalhos/estados vazios, migração automática no boot, desempenho em volume realista e checklist final de qualidade.

### Dependências
- Depende da conclusão das Sprints 1 a 4.

### Execução em Waves

#### Wave 1 — Trilhas Paralelas
- **Agente Desktop-Runtime (`desktop.py`, `backend/core/wsgi.py`, `backend/core/settings.py`):**
  - Configurar **WhiteNoise** no Django para servir `frontend/dist` (assets + fallback SPA `index.html` para rotas do React Router que não começam com `/api/`).
  - Implementar `desktop.py`:
    - Cria diretórios `data/` e `data/attachments/` se ausentes.
    - Roda `call_command('migrate', interactive=False)` no boot.
    - Seleciona porta livre em `127.0.0.1` via `socket`.
    - Inicia **Waitress** em thread daemon e aguarda `GET /api/v1/health` responder `200`.
    - Abre janela nativa **PyWebView** (`title='Minhas Finanças'`, `width=1366`, `height=860`, `min_size=(1024, 680)`) com encerramento limpo ao fechar a janela.
  - Adicionar tasks no `pyproject.toml` (`task dev-backend`, `task build-frontend`, `task desktop`).
- **Agente FE-Polish (`frontend/src/components/shared/`, `frontend/src/pages/*`):**
  - Skeleton loaders, empty states orientados à ação ("Criar primeira conta", "Lançar primeira despesa"), toasts de confirmação/erro amigáveis em `pt-BR`.
  - Paleta de comandos / busca rápida (`Ctrl+K` / `/`) e modal de consulta de atalhos (`?`).
  - Validação visual em temas Claro e Escuro em todas as telas (`1280×800` e `1920×1080`).
- **Agente QA-Hardening (`backend/tests/test_performance_and_e2e.py`):**
  - Criar comando/fixture de seed realista (10.000 lançamentos, 4 contas, 4 cartões, 12 meses de faturas, 8 orçamentos) e testar tempos de resposta (< 100ms p95 nas queries críticas de Dashboard, Contas e Faturas).
  - Testar boot do servidor WSGI + fallback SPA do WhiteNoise + `/api/v1/health` + `/api/v1/openapi.json`.
  - Rodar auditoria de queries N+1 com `django_assert_max_num_queries` nos endpoints principais.

#### Wave 2 — Validação Final & Release Local
- **Integrator:** build completo (`npm --prefix frontend run build`), execução de smoke test real do `poetry run task desktop`, revisão final do `README.md` de execução dev e desktop.

### Critérios de Aceite & DoD (Sprint 5)
- [ ] `poetry run task desktop` sobe a janela nativa PyWebView servindo o frontend React compilado + API Django Ninja em porta local aleatória, sem necessidade de terminal Vite separado.
- [ ] Todas as rotas SPA (`/accounts`, `/cards`, `/reports`, etc.) funcionam mesmo após reload (`F5`) na janela PyWebView.
- [ ] Auditoria de queries confirma ausência de N+1 e p95 `< 100ms` com 10.000 lançamentos.
- [ ] **CLI Gate Final:**
  - `poetry run task lint` (0 erros Ruff)
  - `poetry run task test` (100% passando, cobertura >= 80%)
  - `npm --prefix frontend run typecheck` (0 erros TS)
  - `npm --prefix frontend run build` (build limpo em `frontend/dist`)
