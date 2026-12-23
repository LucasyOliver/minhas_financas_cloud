# Minhas Finanças Desktop

Aplicativo desktop **local-first**, **multi-perfil** e **single-user** para controle financeiro pessoal, construído com **Django + Django Ninja + SQLite (WAL)** no backend, **React + TypeScript + Tailwind CSS + Recharts** no frontend e empacotado nativamente com **PyWebView + Waitress + WhiteNoise** — sem login obrigatório, sem Electron e sem dependência de nuvem.

---

## Visão Geral e Funcionalidades

- **Multi-perfil desde o boot:** inicia pronto no perfil padrão `"Pessoal"` e permite criar e alternar entre perfis isolados (`X-Profile-Id`).
- **Contas Bancárias e Carteiras:** saldo inicial, atual e previsto; transferências (neutras, valor poupado e resgates conforme `include_in_balance`); ajuste de saldo e arquivamento.
- **Lançamentos e Extrato:** receitas, despesas e transferências com **3 datas** (Lançamento, Vencimento e Efetivação), efetivação rápida e em lote, notas e anexos locais (`data/attachments/`, até 10 MB).
- **Recorrências (Fixas e Parceladas):** parcelamento com parcela inicial `>= 1`, recorrências fixas com materialização sob demanda e edição/exclusão nos escopos `only_this`, `this_and_future` e `all`.
- **Cartões de Crédito e Faturas:** fechamento por dias antes do vencimento (`days_before_due`) ou dia fixo (`fixed_day`), limite em aberto e disponível (inclusive negativo), pagamento integral/parcial/múltiplas contas, crédito excedente (`carryover_credit_cents`) e reabertura atômica de fatura.
- **Orçamentos:** abas de Despesas e Receitas, escopos Geral/Categoria/Subcategoria + filtros de Tags e Cartões, histórico mensal de limites, alertas visuais e marcador temporal **"Hoje"**.
- **Dashboard, Gráficos e Relatórios Avançados:** KPIs comparativos contra o mês anterior, ranking de categorias, evolução diária/mensal com subcategorias, fluxo de caixa, drill-down (`Vertical`, `Horizontal`, `Donut`, `Lista`) e **Filtros Salvos**.
- **Produtividade Desktop:** tema Claro/Escuro persistente, paleta de comandos (`Ctrl+K`) e atalhos de teclado globais.

---

## Stack Tecnológica

| Camada | Tecnologias |
|---|---|
| **Backend & API** | Python 3.12–3.14, Django 5.1+, Django Ninja 1.3+, SQLite (`WAL` + `foreign_keys=ON`), `python-decouple` |
| **Runtime Desktop** | Waitress (servidor WSGI em thread daemon), WhiteNoise (serviço de `frontend/dist` + fallback SPA), PyWebView (janela nativa) |
| **Frontend** | React 19, TypeScript (strict), Vite 6, Tailwind CSS v4, TanStack Query, React Router 7, Recharts, Lucide Icons |
| **Qualidade & Automação** | Poetry, Ruff (`line-length = 79`, aspas simples), Taskipy, Pytest + Pytest-Django + Pytest-Cov |

---

## Pré-requisitos

- **Python** `>= 3.12, < 3.15` (3.12 a 3.14)
- **Poetry** `>= 1.9`
- **Node.js** `>= 20` e **npm**
- *(Para abrir a janela nativa PyWebView)*:
  - **Windows:** Microsoft Edge WebView2 (já presente no Windows 10/11)
  - **Linux:** bindings GTK (`PyGObject` + `WebKitGTK`) ou Qt (`PyQt`/`PySide`) conforme documentação do PyWebView

---

## Instalação

### 1. Instalar dependências do Backend

```bash
poetry install
```

Para instalar também o **PyWebView** (necessário para abrir a janela desktop nativa):

```bash
poetry install --with desktop
```

### 2. Instalar dependências do Frontend

```bash
npm --prefix frontend install
```

### 3. Configurar variáveis de ambiente (opcional)

O projeto funciona imediatamente com valores padrão locais. Se quiser personalizar caminhos ou `DEBUG`, copie o arquivo de exemplo:

```bash
cp .env.example .env
```

---

## Execução em Desenvolvimento

Para desenvolver com recarregamento automático (HMR do Vite + proxy `/api` para o Django):

1. **Aplicar migrações (primeira execução):**

   ```bash
   poetry run task migrate
   ```

   *(Opcional)* Popular dados de demonstração realistas:

   ```bash
   poetry run task seed-demo
   ```

2. **Terminal 1 — Backend Django (porta `8000`):**

   ```bash
   poetry run task dev-backend
   ```

   - API disponível em `http://127.0.0.1:8000/api/v1/`
   - Documentação interativa (Swagger/OpenAPI) em `http://127.0.0.1:8000/api/v1/docs`

3. **Terminal 2 — Frontend Vite (porta `5173`):**

   ```bash
   npm --prefix frontend run dev
   ```

   - Interface disponível em `http://localhost:5173`

---

## Execução em Modo Desktop (Produção Local)

No modo desktop, o `desktop.py` executa as migrações automaticamente, garante os diretórios `data/` e `data/attachments/`, seleciona uma porta livre em `127.0.0.1`, inicia o servidor **Waitress** servindo a API e o build estático `frontend/dist` via **WhiteNoise** (com fallback SPA para todas as rotas do React Router) e abre a janela nativa via **PyWebView** (`1366×860`, mínimo `1024×680`).

1. **Compilar o frontend e iniciar o aplicativo desktop:**

   ```bash
   poetry run task build-frontend && poetry run task desktop
   ```

2. **Validação Headless (CI / Linux sem interface gráfica):**

   Sobe o servidor Waitress em uma porta livre, valida `/api/v1/health`, `/`, `/accounts`, o bundle de assets do WhiteNoise e o retorno `404` JSON da API, encerrando o servidor em seguida:

   ```bash
   poetry run task desktop-check
   ```

   *(Equivalente a `poetry run python desktop.py --headless-check`.)*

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
| `desktop` | `python desktop.py` | Abre a janela desktop nativa (Waitress + WhiteNoise + PyWebView) |
| `desktop-check` | `python desktop.py --headless-check` | Valida boot WSGI, healthcheck, SPA fallback e assets em modo headless |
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
