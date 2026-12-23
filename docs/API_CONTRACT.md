# API CONTRACT — Django Ninja (`/api/v1/`)

> **Objetivo:** Contrato fechado entre **Backend (Django + Django Ninja + Pydantic)** e **Frontend (React + TypeScript + TanStack Query)** para permitir desenvolvimento paralelo via **Antigravity Swarm** sem bloqueios ou quebra de tipagem.  
> **Documentação Viva:** Em runtime, o Django Ninja expõe automaticamente o schema OpenAPI em `GET /api/v1/openapi.json` e Swagger UI em `GET /api/v1/docs`.

---

## 1. Convenções Globais da API

| Regra | Padrão |
|---|---|
| **Prefixo de Rotas** | `/api/v1/` |
| **Autenticação** | Nenhuma (app desktop single-user, local-first em `127.0.0.1`) |
| **Escopo de Perfil** | Header opcional `X-Profile-Id: <int>` (ou query param `?profile_id=<int>`). Se omitido, o backend usa o perfil com `is_default = True` (`"Pessoal"`). |
| **Valores Monetários** | Sempre `int` em **centavos** com sufixo `*_cents` (ex.: `15099` = `R$ 150,99`). Nunca `float`. |
| **Datas e Competências** | Datas em ISO `YYYY-MM-DD`; meses de competência em `YYYY-MM` (ou par `year: int`, `month: int`); timestamps em ISO-8601 UTC. |
| **JSON Case** | `snake_case` em todos os payloads de request e response (alinhado aos models Python/Pydantic). |
| **Paginação** | Listagens extensas (`/transactions`) retornam `{ items: T[], total: int, page: int, page_size: int }`. |

### 1.1 Envelope Padrão de Erros & Códigos HTTP

```python
class ErrorOut(Schema):
    code: str                    # Ex.: 'PROTECTED_DELETE', 'INVALID_DATE_RANGE', 'NOT_FOUND'
    detail: str                  # Mensagem amigável em pt-BR
    errors: list[dict] | None = None
```

| Status | Quando usar |
|---|---|
| `200 OK` | Leitura, atualização ou ação de domínio concluída |
| `201 Created` | Criação de recurso |
| `204 No Content` | Exclusão concluída sem corpo |
| `400 Bad Request` | Regra de negócio violada (ex.: transferência para mesma conta, categoria filha de subcategoria) |
| `404 Not Found` | Recurso inexistente ou pertencente a outro perfil |
| `409 Conflict` | Tentativa de exclusão bloqueada por `PROTECT` (ex.: conta/categoria com lançamentos) ou nome duplicado |
| `422 Unprocessable Entity` | Erro de validação de schema Pydantic (retornado nativamente pelo Django Ninja) |

---

## 2. Health & Meta (`backend/core/api.py`)

### `GET /api/v1/health`
Usado pelo `desktop.py` para aguardar o boot do Waitress antes de abrir o PyWebView.

**Response `200`:**
```json
{
  "status": "ok",
  "db_journal_mode": "wal",
  "foreign_keys": true,
  "default_profile_id": 1,
  "app_version": "0.1.0"
}
```

---

## 3. Perfis (`backend/apps/profiles/api.py`)

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/profiles` | Lista perfis (`?include_archived=false`) |
| `POST` | `/api/v1/profiles` | Cria novo perfil |
| `PATCH` | `/api/v1/profiles/{profile_id}` | Atualiza nome, ícone, cor ou `is_default` |
| `POST` | `/api/v1/profiles/{profile_id}/archive` | Arquiva/desarquiva perfil (impede arquivar o último perfil ativo) |

```python
class ProfileIn(Schema):
    name: str
    icon: str = 'user'
    color: str = '#2563EB'
    is_default: bool = False


class ProfilePatchIn(Schema):
    name: str | None = None
    icon: str | None = None
    color: str | None = None
    is_default: bool | None = None


class ProfileOut(Schema):
    id: int
    name: str
    icon: str
    color: str
    is_default: bool
    is_archived: bool
    created_at: datetime
```

---

## 4. Contas (`backend/apps/accounts/api.py`)

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/accounts` | Lista contas com resumo mensal (`?year=2026&month=1&search=&include_archived=false`) |
| `POST` | `/api/v1/accounts` | Cria conta |
| `GET` | `/api/v1/accounts/{account_id}` | Detalhe de uma conta + saldos do mês (`?year=&month=`) |
| `PATCH` | `/api/v1/accounts/{account_id}` | Atualiza conta |
| `POST` | `/api/v1/accounts/{account_id}/archive` | Arquiva/desarquiva conta |
| `POST` | `/api/v1/accounts/{account_id}/adjust-balance` | Cria lançamento de ajuste para bater o saldo atual desejado |

```python
AccountType = Literal['checking', 'savings', 'wallet', 'investment', 'other']


class AccountIn(Schema):
    name: str
    account_type: AccountType = 'checking'
    institution: str | None = None
    icon: str = 'landmark'
    color: str = '#2563EB'
    initial_balance_cents: int = 0
    include_in_balance: bool = True
    is_default: bool = False


class AccountPatchIn(Schema):
    name: str | None = None
    account_type: AccountType | None = None
    institution: str | None = None
    icon: str | None = None
    color: str | None = None
    initial_balance_cents: int | None = None
    include_in_balance: bool | None = None
    is_default: bool | None = None


class AccountSummaryOut(Schema):
    id: int
    name: str
    account_type: AccountType
    institution: str | None
    icon: str
    color: str
    initial_balance_cents: int
    include_in_balance: bool
    is_default: bool
    is_archived: bool
    # Campos calculados no mês solicitado (desktop4.png)
    opening_balance_cents: int
    income_cents: int
    expense_cents: int
    transfer_in_cents: int
    transfer_out_cents: int
    current_balance_cents: int
    projected_balance_cents: int


class AccountsListOut(Schema):
    items: list[AccountSummaryOut]
    totals: 'AccountsTotalsOut'


class AccountsTotalsOut(Schema):
    income_effective_cents: int
    expense_effective_cents: int
    current_balance_cents: int        # Apenas contas com include_in_balance=True
    projected_balance_cents: int      # Apenas contas com include_in_balance=True
    all_accounts_balance_cents: int   # Soma de todas as contas listadas


class AdjustBalanceIn(Schema):
    target_balance_cents: int
    date: date
    description: str = 'Ajuste de saldo'
    category_id: int | None = None
```

---

## 5. Categorias e Tags (`backend/apps/categories/api.py`)

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/categories` | Lista árvore de categorias + subcategorias (`?type=expense\|income&include_archived=false`) |
| `POST` | `/api/v1/categories` | Cria categoria raiz ou subcategoria (`parent_id`) |
| `PATCH` | `/api/v1/categories/{category_id}` | Atualiza categoria/subcategoria |
| `POST` | `/api/v1/categories/{category_id}/archive` | Arquiva/desarquiva categoria (e subcategorias) |
| `DELETE` | `/api/v1/categories/{category_id}` | Exclui categoria sem lançamentos (`409` se protegida) |
| `GET` | `/api/v1/tags` | Lista tags do perfil (`?include_archived=false`) |
| `POST` | `/api/v1/tags` | Cria tag |
| `PATCH` | `/api/v1/tags/{tag_id}` | Atualiza tag |
| `DELETE` | `/api/v1/tags/{tag_id}` | Exclui tag sem vínculos (`409` se protegida) |

```python
CategoryType = Literal['expense', 'income']


class CategoryIn(Schema):
    name: str
    type: CategoryType
    parent_id: int | None = None
    icon: str = 'tag'
    color: str = '#64748B'


class CategoryPatchIn(Schema):
    name: str | None = None
    icon: str | None = None
    color: str | None = None


class CategoryOut(Schema):
    id: int
    parent_id: int | None
    name: str
    type: CategoryType
    icon: str
    color: str
    is_archived: bool
    subcategories: list['CategoryOut'] = []


class TagIn(Schema):
    name: str
    color: str = '#64748B'


class TagOut(Schema):
    id: int
    name: str
    color: str
    is_archived: bool
    usage_count: int = 0
```

---

## 6. Lançamentos, Recorrências e Anexos (`backend/apps/transactions/api.py`)

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/transactions` | Extrato paginado e filtrado (executa materialização lazy até `date_end` antes da consulta) |
| `POST` | `/api/v1/transactions` | Cria lançamento avulso, transferência, parcelamento (`installment`) ou regra fixa (`fixed`) |
| `GET` | `/api/v1/transactions/{tx_id}` | Detalhe completo de um lançamento |
| `PATCH` | `/api/v1/transactions/{tx_id}` | Edita lançamento (`?scope=only_this\|this_and_future\|all`) |
| `DELETE` | `/api/v1/transactions/{tx_id}` | Exclui lançamento (`?scope=only_this\|this_and_future\|all`) |
| `POST` | `/api/v1/transactions/{tx_id}/toggle-effective` | Alterna efetivação (`date_effective` opcional no body) |
| `POST` | `/api/v1/transactions/batch-effective` | Efetiva ou desefetiva múltiplos lançamentos de uma vez |
| `POST` | `/api/v1/transactions/{tx_id}/attachment` | Upload multipart de comprovante local (`pdf/png/jpg/jpeg/webp`, máx 10 MB) |
| `GET` | `/api/v1/transactions/{tx_id}/attachment` | Download/preview seguro do comprovante local |
| `DELETE` | `/api/v1/transactions/{tx_id}/attachment` | Remove anexo do disco e limpa `attachment_path` |

### Query Params de `GET /api/v1/transactions`
- `year: int | None`, `month: int | None` (ou `date_start: date`, `date_end: date`)
- `date_reference: Literal['transaction', 'due', 'effective'] = 'due'`
- `type: Literal['income', 'expense', 'transfer', 'invoice_payment'] | None`
- `status: Literal['all', 'effective', 'pending'] = 'all'`
- `recurrence_type: Literal['variable', 'fixed', 'installment'] | None`
- `account_id: int | None`, `credit_card_id: int | None`, `invoice_id: int | None`
- `category_id: int | None` *(quando pai, inclui subcategorias)*, `tag_ids: list[int] | None`
- `debit_only: bool = False`
- `search: str | None`
- `sort_by: Literal['date_due_asc', 'date_due_desc', 'date_transaction_desc', 'amount_desc', 'amount_asc'] = 'date_due_asc'`
- `page: int = 1`, `page_size: int = 50`

### Schemas Pydantic
```python
TxType = Literal['income', 'expense', 'transfer', 'invoice_payment']
CreateTxType = Literal['income', 'expense', 'transfer']
RecurrenceType = Literal['variable', 'fixed', 'installment']
RecurrenceFrequency = Literal['daily', 'weekly', 'biweekly', 'monthly', 'yearly']
RecurrenceScope = Literal['only_this', 'this_and_future', 'all']


class RecurrenceConfigIn(Schema):
    frequency: RecurrenceFrequency = 'monthly'
    interval_count: int = 1
    end_date: date | None = None
    # Exclusivos para installment:
    total_installments: int | None = None     # >= 2
    start_installment: int = 1                # Permite ex.: 3/12
    amount_mode: Literal['per_installment', 'total_divided'] = 'per_installment'


class TransactionCreateIn(Schema):
    type: CreateTxType
    description: str
    amount_cents: int                         # > 0
    date_transaction: date
    date_due: date | None = None              # Para cartão, calculado pela fatura; para conta, default = date_transaction
    date_effective: date | None = None        # Obrigatório se is_effective=True (default = date_due)
    is_effective: bool = False
    account_id: int | None = None
    destination_account_id: int | None = None # Obrigatório se type='transfer'
    credit_card_id: int | None = None         # Mutuamente exclusivo com account_id
    category_id: int | None = None            # Obrigatório para income/expense
    tag_ids: list[int] = []
    recurrence_type: RecurrenceType = 'variable'
    recurrence: RecurrenceConfigIn | None = None
    notes: str | None = None


class TransactionPatchIn(Schema):
    description: str | None = None
    amount_cents: int | None = None
    date_transaction: date | None = None
    date_due: date | None = None
    date_effective: date | None = None
    is_effective: bool | None = None
    account_id: int | None = None
    destination_account_id: int | None = None
    credit_card_id: int | None = None
    category_id: int | None = None
    tag_ids: list[int] | None = None
    notes: str | None = None


class TransactionOut(Schema):
    id: int
    type: TxType
    description: str
    amount_cents: int
    date_transaction: date
    date_due: date
    date_effective: date | None
    is_effective: bool
    account_id: int | None
    account_name: str | None
    destination_account_id: int | None
    destination_account_name: str | None
    credit_card_id: int | None
    credit_card_name: str | None
    invoice_id: int | None
    category_id: int | None
    category_name: str | None
    category_color: str | None
    category_icon: str | None
    parent_category_name: str | None
    recurrence_type: RecurrenceType
    recurrence_rule_id: int | None
    installment_number: int | None
    installment_total: int | None
    is_recurrence_override: bool
    tags: list[TagOut]
    notes: str | None
    has_attachment: bool
    attachment_filename: str | None
    created_at: datetime


class TransactionListOut(Schema):
    items: list[TransactionOut]
    total: int
    page: int
    page_size: int
    summary: 'TransactionListSummaryOut'


class TransactionListSummaryOut(Schema):
    income_effective_cents: int
    income_pending_cents: int
    expense_effective_cents: int
    expense_pending_cents: int
    net_effective_cents: int
    net_projected_cents: int


class ToggleEffectiveIn(Schema):
    is_effective: bool
    date_effective: date | None = None


class BatchEffectiveIn(Schema):
    transaction_ids: list[int]
    is_effective: bool
    date_effective: date | None = None
```

---

## 7. Cartões de Crédito e Faturas (`backend/apps/cards/api.py`)

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/cards` | Grid de cartões + resumo da fatura do mês (`?year=2026&month=1&include_archived=false`) |
| `POST` | `/api/v1/cards` | Cadastra cartão de crédito |
| `PATCH` | `/api/v1/cards/{card_id}` | Edita cartão |
| `POST` | `/api/v1/cards/{card_id}/archive` | Arquiva/desarquiva cartão |
| `GET` | `/api/v1/cards/{card_id}/invoices/{year}/{month}` | Detalhe da fatura (lançamentos, créditos, pagamentos parciais) |
| `POST` | `/api/v1/cards/invoices/{invoice_id}/payments` | Registra pagamento integral, parcial ou excedente (gera débito `invoice_payment` na conta) |
| `POST` | `/api/v1/cards/invoices/{invoice_id}/reopen` | Reabre fatura e estorna atomicamente pagamentos e `carryover_credit_cents` propagado |
| `POST` | `/api/v1/cards/invoices/{invoice_id}/close` | Fecha manualmente uma fatura aberta |

```python
CardBrand = Literal['mastercard', 'visa', 'elo', 'amex', 'hipercard', 'other']
ClosingMode = Literal['days_before_due', 'fixed_day']
InvoiceStatus = Literal['open', 'closed', 'partially_paid', 'paid']


class CreditCardIn(Schema):
    name: str
    brand: CardBrand = 'mastercard'
    institution: str | None = None
    icon: str = 'credit-card'
    color: str = '#7C3AED'
    credit_limit_cents: int
    default_payment_account_id: int
    closing_mode: ClosingMode = 'days_before_due'
    closing_days_before_due: int | None = 7
    closing_day: int | None = None
    due_day: int
    is_default: bool = False


class CreditCardPatchIn(Schema):
    name: str | None = None
    brand: CardBrand | None = None
    institution: str | None = None
    color: str | None = None
    credit_limit_cents: int | None = None
    default_payment_account_id: int | None = None
    closing_mode: ClosingMode | None = None
    closing_days_before_due: int | None = None
    closing_day: int | None = None
    due_day: int | None = None
    is_default: bool | None = None


class CardOverviewOut(Schema):
    id: int
    name: str
    brand: CardBrand
    institution: str | None
    icon: str
    color: str
    credit_limit_cents: int
    open_amount_cents: int
    available_limit_cents: int              # Pode ser negativo
    current_invoice_open_cents: int         # Segmento 1 da barra dupla
    other_invoices_open_cents: int          # Segmento 2 da barra dupla
    default_payment_account_id: int
    default_payment_account_name: str
    closing_mode: ClosingMode
    closing_days_before_due: int | None
    closing_day: int | None
    due_day: int
    is_default: bool
    is_archived: bool
    invoice: 'InvoiceSummaryOut'


class InvoiceSummaryOut(Schema):
    id: int | None                          # None se ainda não houver lançamentos no mês
    reference_year: int
    reference_month: int
    closing_date: date
    due_date: date
    status: InvoiceStatus
    gross_cents: int
    refunds_cents: int
    carryover_credit_cents: int
    net_due_cents: int
    paid_cents: int
    remaining_cents: int


class CardsListOut(Schema):
    items: list[CardOverviewOut]
    totals: 'CardsTotalsOut'


class CardsTotalsOut(Schema):
    total_available_limit_cents: int
    total_month_expenses_cents: int
    total_invoices_cents: int


class InvoicePaymentIn(Schema):
    account_id: int
    amount_cents: int                       # > 0 (parcial, integral ou excedente)
    payment_date: date
    notes: str | None = None


class InvoicePaymentOut(Schema):
    id: int
    account_id: int
    account_name: str
    transaction_id: int
    amount_cents: int
    payment_date: date
    notes: str | None


class InvoiceDetailOut(Schema):
    card_id: int
    card_name: str
    card_color: str
    summary: InvoiceSummaryOut
    transactions: list[TransactionOut]
    payments: list[InvoicePaymentOut]
```

---

## 8. Orçamentos (`backend/apps/budgets/api.py`)

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/budgets` | Lista orçamentos avaliados no mês (`?year=2026&month=1&budget_type=expense\|income`) |
| `POST` | `/api/v1/budgets` | Cria orçamento (mensal recorrente ou custom) + registro inicial em `budget_limit_history` |
| `PATCH` | `/api/v1/budgets/{budget_id}` | Atualiza orçamento (alteração de `limit_cents` exige `effective_from_month` para preservar histórico) |
| `POST` | `/api/v1/budgets/{budget_id}/archive` | Arquiva a partir de `archived_from_month` (`YYYY-MM`), preservando histórico anterior |

```python
BudgetScope = Literal['general', 'category', 'subcategory']
BudgetPeriodType = Literal['monthly', 'custom']
DateReference = Literal['transaction', 'due', 'effective']


class BudgetIn(Schema):
    name: str
    budget_type: Literal['expense', 'income'] = 'expense'
    scope: BudgetScope
    category_id: int | None = None
    period_type: BudgetPeriodType = 'monthly'
    start_month: str | None = None          # 'YYYY-MM'
    custom_start_date: date | None = None
    custom_end_date: date | None = None
    limit_cents: int                        # >= 0
    date_reference: DateReference = 'due'
    alert_threshold_percent: int = 80
    include_in_forecast: bool = False
    tag_ids: list[int] = []
    credit_card_ids: list[int] = []


class BudgetPatchIn(Schema):
    name: str | None = None
    limit_cents: int | None = None
    effective_from_month: str | None = None # 'YYYY-MM' (default = mês atual da tela)
    date_reference: DateReference | None = None
    alert_threshold_percent: int | None = None
    include_in_forecast: bool | None = None
    tag_ids: list[int] | None = None
    credit_card_ids: list[int] | None = None


class BudgetEvaluatedOut(Schema):
    id: int
    name: str
    budget_type: Literal['expense', 'income']
    scope: BudgetScope
    category_id: int | None
    category_icon: str | None
    category_color: str | None
    period_type: BudgetPeriodType
    date_reference: DateReference
    alert_threshold_percent: int
    include_in_forecast: bool
    tag_ids: list[int]
    credit_card_ids: list[int]
    limit_cents: int
    spent_effective_cents: int
    spent_total_cents: int
    current_balance_cents: int              # limit - spent_effective
    projected_balance_cents: int            # limit - spent_total
    utilization_percent: float              # 1 casa decimal para barra de progresso UI
    alert_status: Literal['ok', 'warning', 'exceeded']


class BudgetsListOut(Schema):
    items: list[BudgetEvaluatedOut]
    today_marker_percent: float | None      # Preenchido quando (year, month) == mês corrente
```

---

## 9. Dashboard, Gráficos e Relatórios Avançados (`backend/apps/reports/api.py`)

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/dashboard` | Payload consolidado da tela principal (`desktop1.png`) em uma única chamada |
| `GET` | `/api/v1/analytics/overview` | Dados das 4 visualizações da tela Gráficos (`desktop3.png`) |
| `GET` | `/api/v1/analytics/category-evolution` | Série diária ou mensal de uma categoria + drill-down de subcategorias (`desktop3.png`) |
| `POST` | `/api/v1/reports/query` | Executa o motor de filtros avançados (`desktop7.png`) e retorna dados para `desktop6.png` |
| `GET` | `/api/v1/reports/saved-filters` | Lista filtros salvos |
| `POST` | `/api/v1/reports/saved-filters` | Salva combinação de filtros |
| `PATCH` | `/api/v1/reports/saved-filters/{filter_id}` | Atualiza filtro salvo |
| `DELETE` | `/api/v1/reports/saved-filters/{filter_id}` | Remove filtro salvo |

### 9.1 `GET /api/v1/dashboard`
**Query params:** `year: int`, `month: int`, `date_reference: DateReference = 'due'`, `include_pending: bool = True`

```python
class KpiMetricOut(Schema):
    amount_cents: int
    vs_previous_month_percent: float | None # Ex.: -48.0 ou +12.5 (None se mês anterior = 0)


class CategoryRankItemOut(Schema):
    category_id: int
    name: str
    icon: str
    color: str
    total_cents: int
    percent: float


class RecurrenceBreakdownOut(Schema):
    total_cents: int
    fixed_cents: int
    fixed_percent: float
    installment_cents: int
    installment_percent: float
    variable_cents: int
    variable_percent: float


class CashFlowPointOut(Schema):
    label: str                              # 'Jan', 'Fev' ou '01'..'31'
    income_cents: int
    expense_cents: int
    balance_cents: int


class DashboardOut(Schema):
    year: int
    month: int
    balance_timeline: dict                  # { opening_cents, current_cents, projected_cents }
    kpis: dict                              # { accounts_balance: KpiMetricOut, total_received: KpiMetricOut,
                                            #   total_spent: KpiMetricOut, total_invoices: KpiMetricOut }
    category_ranking: list[CategoryRankItemOut]
    category_ranking_total_cents: int
    budgets: list[BudgetEvaluatedOut]
    today_marker_percent: float | None
    expenses_by_recurrence: RecurrenceBreakdownOut
    accounts: list[AccountSummaryOut]
    accounts_totals: AccountsTotalsOut
    cash_flow: list[CashFlowPointOut]
    transfers_summary: dict                 # { saved_cents, withdrawal_cents, neutral_transfer_cents }
```

### 9.2 `POST /api/v1/reports/query` (`desktop6.png` e `desktop7.png`)

```python
class ReportFilterIn(Schema):
    report_type: Literal['expense', 'income', 'cashflow', 'all'] = 'expense'
    date_start: date
    date_end: date
    date_reference: DateReference = 'due'
    status: Literal['all', 'effective', 'pending'] = 'all'
    include_pending: bool = True
    recurrence_types: list[RecurrenceType] = []      # Vazio = todas
    sort_by: Literal['due_asc', 'due_desc', 'transaction_desc', 'amount_desc', 'amount_asc'] = 'due_asc'
    group_by: Literal['none', 'category', 'subcategory', 'account', 'card', 'tag'] = 'category'
    chart_type: Literal['horizontal_bar', 'vertical_bar', 'donut', 'daily_evolution', 'monthly_evolution'] = 'horizontal_bar'
    category_ids: list[int] = []
    tag_ids: list[int] = []
    account_ids: list[int] = []
    credit_card_ids: list[int] = []
    debit_only: bool = False


class ReportGroupItemOut(Schema):
    key: str
    label: str
    icon: str | None
    color: str | None
    total_cents: int
    percent: float
    transaction_count: int


class ReportSeriesPointOut(Schema):
    period: str                             # 'YYYY-MM-DD' ou 'YYYY-MM'
    income_cents: int
    expense_cents: int
    net_cents: int


class ReportQueryOut(Schema):
    total_cents: int
    total_income_cents: int
    total_expense_cents: int
    saved_cents: int
    withdrawal_cents: int
    groups: list[ReportGroupItemOut]
    series: list[ReportSeriesPointOut]
    transactions: list[TransactionOut]


class SavedFilterIn(Schema):
    name: str
    report_type: Literal['expense', 'income', 'cashflow', 'all'] = 'expense'
    filter_config: ReportFilterIn
    is_favorite: bool = False


class SavedFilterOut(Schema):
    id: int
    name: str
    report_type: str
    filter_config: ReportFilterIn
    is_favorite: bool
    created_at: datetime
```
