# DATABASE — Schema SQLite & Modelagem Django ORM

> **Banco de Dados:** SQLite 3 (Local-First em `data/db.sqlite3`)  
> **Convenções Obrigatórias:**
> - Valores monetários **sempre em centavos (`INTEGER` / `models.BigIntegerField`)**.
> - Integridade referencial estrita: `PRAGMA foreign_keys=ON` + `on_delete=models.PROTECT` nas FKs de domínio (cascade apenas em tabelas de junção puras e exceções de regra).
> - Auditoria temporal em todas as tabelas de domínio: `created_at` e `updated_at` (ISO-8601 UTC).
> - Modo de concorrência local: `PRAGMA journal_mode=WAL`, `PRAGMA synchronous=NORMAL`, `PRAGMA busy_timeout=5000`.

---

## 1. Configuração SQLite no Django (`backend/core/db_signals.py`)

Registrar no `AppConfig.ready()` para garantir integridade e desempenho em todas as conexões (inclusive testes Pytest e threads do Waitress):

```python
from django.db.backends.signals import connection_created
from django.dispatch import receiver


@receiver(connection_created)
def configure_sqlite_pragmas(sender, connection, **kwargs):
    if connection.vendor != 'sqlite':
        return
    with connection.cursor() as cursor:
        cursor.execute('PRAGMA foreign_keys = ON;')
        cursor.execute('PRAGMA journal_mode = WAL;')
        cursor.execute('PRAGMA synchronous = NORMAL;')
        cursor.execute('PRAGMA busy_timeout = 5000;')
```

---

## 2. Diagrama Entidade-Relacionamento (ERD)

```mermaid
erDiagram
    PROFILES ||--o{ ACCOUNTS : owns
    PROFILES ||--o{ CATEGORIES : owns
    PROFILES ||--o{ TAGS : owns
    PROFILES ||--o{ CREDIT_CARDS : owns
    PROFILES ||--o{ RECURRENCE_RULES : owns
    PROFILES ||--o{ TRANSACTIONS : owns
    PROFILES ||--o{ BUDGETS : owns
    PROFILES ||--o{ SAVED_FILTERS : owns

    CATEGORIES ||--o{ CATEGORIES : parent_of
    ACCOUNTS ||--o{ CREDIT_CARDS : default_payment_account
    CREDIT_CARDS ||--o{ CARD_INVOICES : generates
    CARD_INVOICES ||--o{ INVOICE_PAYMENTS : receives
    ACCOUNTS ||--o{ INVOICE_PAYMENTS : paid_from
    TRANSACTIONS ||--o| INVOICE_PAYMENTS : debit_ledger_entry

    RECURRENCE_RULES ||--o{ TRANSACTIONS : materializes
    RECURRENCE_RULES ||--o{ RECURRENCE_EXCEPTIONS : skips

    ACCOUNTS ||--o{ TRANSACTIONS : origin_account
    ACCOUNTS ||--o{ TRANSACTIONS : destination_account
    CREDIT_CARDS ||--o{ TRANSACTIONS : card_purchase
    CARD_INVOICES ||--o{ TRANSACTIONS : billed_in
    CATEGORIES ||--o{ TRANSACTIONS : classifies

    TRANSACTIONS ||--o{ TRANSACTION_TAGS : tagged_with
    TAGS ||--o{ TRANSACTION_TAGS : applied_to

    BUDGETS ||--o{ BUDGET_LIMIT_HISTORY : versioned_limits
    BUDGETS ||--o{ BUDGET_TAGS : filtered_by_tags
    TAGS ||--o{ BUDGET_TAGS : in_budget
    BUDGETS ||--o{ BUDGET_CARDS : filtered_by_cards
    CREDIT_CARDS ||--o{ BUDGET_CARDS : in_budget
```

---

## 3. DDL Completo (SQLite) & Mapeamento por App Django

### 3.1 App `profiles` — `profiles`
Entidade raiz de isolamento (ex.: `Pessoal`, `Empresa`). Migration inicial faz seed do registro `"Pessoal"` (`is_default = 1`).

```sql
CREATE TABLE profiles (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    name            VARCHAR(80) NOT NULL UNIQUE,
    icon            VARCHAR(40) NOT NULL DEFAULT 'user',
    color           VARCHAR(20) NOT NULL DEFAULT '#2563EB',
    is_default      INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
    is_archived     INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

---

### 3.2 App `accounts` — `accounts`
Contas correntes, poupanças, carteiras e investimentos.

```sql
CREATE TABLE accounts (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id            INTEGER NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
    name                  VARCHAR(100) NOT NULL,
    account_type          VARCHAR(20) NOT NULL DEFAULT 'checking'
                          CHECK (account_type IN ('checking', 'savings', 'wallet', 'investment', 'other')),
    institution           VARCHAR(40) NULL,
    icon                  VARCHAR(40) NOT NULL DEFAULT 'landmark',
    color                 VARCHAR(20) NOT NULL DEFAULT '#2563EB',
    initial_balance_cents INTEGER NOT NULL DEFAULT 0,
    include_in_balance    INTEGER NOT NULL DEFAULT 1 CHECK (include_in_balance IN (0, 1)),
    is_default            INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
    is_archived           INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
    created_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (profile_id, name)
);

CREATE INDEX idx_accounts_profile_active
    ON accounts (profile_id, is_archived, include_in_balance);
```
> **Django ORM:** `profile = models.ForeignKey('profiles.Profile', on_delete=models.PROTECT, related_name='accounts')`, `initial_balance_cents = models.BigIntegerField(default=0)`.

---

### 3.3 App `categories` — `categories` e `tags`
Categorias com hierarquia de até 2 níveis (`parent_id IS NULL` = categoria pai; `parent_id IS NOT NULL` = subcategoria) e Tags livres.

```sql
CREATE TABLE categories (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id  INTEGER NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
    parent_id   INTEGER NULL REFERENCES categories(id) ON DELETE RESTRICT,
    name        VARCHAR(80) NOT NULL,
    type        VARCHAR(10) NOT NULL CHECK (type IN ('expense', 'income')),
    icon        VARCHAR(40) NOT NULL DEFAULT 'tag',
    color       VARCHAR(20) NOT NULL DEFAULT '#64748B',
    is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
    created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (parent_id IS NULL OR parent_id != id)
);

CREATE UNIQUE INDEX uq_categories_root_name
    ON categories (profile_id, type, name)
    WHERE parent_id IS NULL;

CREATE UNIQUE INDEX uq_categories_sub_name
    ON categories (profile_id, parent_id, name)
    WHERE parent_id IS NOT NULL;

CREATE INDEX idx_categories_profile_type
    ON categories (profile_id, type, parent_id, is_archived);

CREATE TABLE tags (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id  INTEGER NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
    name        VARCHAR(60) NOT NULL,
    color       VARCHAR(20) NOT NULL DEFAULT '#64748B',
    is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
    created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (profile_id, name)
);
```
> **Regra de validação no Service/Model:** impedir profundidade > 2 (`if parent and parent.parent_id is not None: raise ValidationError`) e exigir `parent.type == self.type` e `parent.profile_id == self.profile_id`.

---

### 3.4 App `cards` — `credit_cards`, `card_invoices` e `invoice_payments`

```sql
CREATE TABLE credit_cards (
    id                         INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id                 INTEGER NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
    default_payment_account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    name                       VARCHAR(100) NOT NULL,
    brand                      VARCHAR(20) NOT NULL DEFAULT 'mastercard'
                               CHECK (brand IN ('mastercard', 'visa', 'elo', 'amex', 'hipercard', 'other')),
    institution                VARCHAR(40) NULL,
    icon                       VARCHAR(40) NOT NULL DEFAULT 'credit-card',
    color                      VARCHAR(20) NOT NULL DEFAULT '#7C3AED',
    credit_limit_cents         INTEGER NOT NULL CHECK (credit_limit_cents >= 0),
    closing_mode               VARCHAR(20) NOT NULL DEFAULT 'days_before_due'
                               CHECK (closing_mode IN ('days_before_due', 'fixed_day')),
    closing_days_before_due    INTEGER NULL CHECK (closing_days_before_due BETWEEN 1 AND 28),
    closing_day                INTEGER NULL CHECK (closing_day BETWEEN 1 AND 31),
    due_day                    INTEGER NOT NULL CHECK (due_day BETWEEN 1 AND 31),
    is_default                 INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
    is_archived                INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
    created_at                 DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at                 DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (profile_id, name),
    CHECK (
        (closing_mode = 'days_before_due' AND closing_days_before_due IS NOT NULL)
        OR (closing_mode = 'fixed_day' AND closing_day IS NOT NULL)
    )
);

CREATE INDEX idx_credit_cards_profile
    ON credit_cards (profile_id, is_archived);

CREATE TABLE card_invoices (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    credit_card_id          INTEGER NOT NULL REFERENCES credit_cards(id) ON DELETE RESTRICT,
    reference_year          INTEGER NOT NULL CHECK (reference_year BETWEEN 2000 AND 2100),
    reference_month         INTEGER NOT NULL CHECK (reference_month BETWEEN 1 AND 12),
    closing_date            DATE NOT NULL,
    due_date                DATE NOT NULL,
    status                  VARCHAR(20) NOT NULL DEFAULT 'open'
                            CHECK (status IN ('open', 'closed', 'partially_paid', 'paid')),
    carryover_credit_cents  INTEGER NOT NULL DEFAULT 0 CHECK (carryover_credit_cents >= 0),
    closed_at               DATETIME NULL,
    paid_at                 DATETIME NULL,
    created_at              DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at              DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (credit_card_id, reference_year, reference_month)
);

CREATE INDEX idx_card_invoices_lookup
    ON card_invoices (credit_card_id, status, due_date);

CREATE INDEX idx_card_invoices_period
    ON card_invoices (reference_year, reference_month, due_date);

CREATE TABLE invoice_payments (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id      INTEGER NOT NULL REFERENCES card_invoices(id) ON DELETE RESTRICT,
    account_id      INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    transaction_id  INTEGER NOT NULL UNIQUE REFERENCES transactions(id) ON DELETE RESTRICT,
    amount_cents    INTEGER NOT NULL CHECK (amount_cents > 0),
    payment_date    DATE NOT NULL,
    notes           TEXT NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_invoice_payments_invoice
    ON invoice_payments (invoice_id, payment_date);
```

---

### 3.5 App `transactions` — `recurrence_rules`, `recurrence_exceptions`, `transactions` e `transaction_tags`

```sql
CREATE TABLE recurrence_rules (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id              INTEGER NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
    kind                    VARCHAR(20) NOT NULL CHECK (kind IN ('fixed', 'installment')),
    transaction_type        VARCHAR(20) NOT NULL CHECK (transaction_type IN ('income', 'expense', 'transfer')),
    description             VARCHAR(200) NOT NULL,
    amount_cents            INTEGER NOT NULL CHECK (amount_cents > 0),
    account_id              INTEGER NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    destination_account_id  INTEGER NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    credit_card_id          INTEGER NULL REFERENCES credit_cards(id) ON DELETE RESTRICT,
    category_id             INTEGER NULL REFERENCES categories(id) ON DELETE RESTRICT,
    frequency               VARCHAR(20) NOT NULL DEFAULT 'monthly'
                            CHECK (frequency IN ('daily', 'weekly', 'biweekly', 'monthly', 'yearly')),
    interval_count          INTEGER NOT NULL DEFAULT 1 CHECK (interval_count >= 1),
    day_of_month            INTEGER NULL CHECK (day_of_month BETWEEN 1 AND 31),
    start_date              DATE NOT NULL,
    end_date                DATE NULL,
    total_installments      INTEGER NULL CHECK (total_installments >= 2),
    start_installment       INTEGER NOT NULL DEFAULT 1 CHECK (start_installment >= 1),
    is_active               INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    notes                   TEXT NULL,
    created_at              DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at              DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_recurrence_rules_active
    ON recurrence_rules (profile_id, kind, is_active, start_date);

CREATE TABLE recurrence_exceptions (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    recurrence_rule_id  INTEGER NOT NULL REFERENCES recurrence_rules(id) ON DELETE CASCADE,
    occurrence_date     DATE NOT NULL,
    reason              VARCHAR(40) NOT NULL DEFAULT 'deleted_occurrence',
    created_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (recurrence_rule_id, occurrence_date)
);

CREATE TABLE transactions (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id              INTEGER NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
    type                    VARCHAR(20) NOT NULL
                            CHECK (type IN ('income', 'expense', 'transfer', 'invoice_payment')),
    description             VARCHAR(200) NOT NULL,
    amount_cents            INTEGER NOT NULL CHECK (amount_cents > 0),

    -- 3 datas obrigatórias de referência
    date_transaction        DATE NOT NULL,
    date_due                DATE NOT NULL,
    date_effective          DATE NULL,
    is_effective            INTEGER NOT NULL DEFAULT 0 CHECK (is_effective IN (0, 1)),

    -- Contas / Cartão / Fatura / Categoria
    account_id              INTEGER NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    destination_account_id  INTEGER NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    credit_card_id          INTEGER NULL REFERENCES credit_cards(id) ON DELETE RESTRICT,
    invoice_id              INTEGER NULL REFERENCES card_invoices(id) ON DELETE RESTRICT,
    category_id             INTEGER NULL REFERENCES categories(id) ON DELETE RESTRICT,

    -- Recorrência e Parcelamento
    recurrence_type         VARCHAR(20) NOT NULL DEFAULT 'variable'
                            CHECK (recurrence_type IN ('variable', 'fixed', 'installment')),
    recurrence_rule_id      INTEGER NULL REFERENCES recurrence_rules(id) ON DELETE SET NULL,
    occurrence_date         DATE NULL,
    installment_number      INTEGER NULL CHECK (installment_number >= 1),
    installment_total       INTEGER NULL CHECK (installment_total >= 2),
    is_recurrence_override  INTEGER NOT NULL DEFAULT 0 CHECK (is_recurrence_override IN (0, 1)),

    -- Metadados extras MVP
    notes                   TEXT NULL,
    attachment_path         VARCHAR(500) NULL,
    created_at              DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at              DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    -- Invariantes estruturais
    CHECK (
        (type = 'transfer' AND account_id IS NOT NULL AND destination_account_id IS NOT NULL
            AND account_id != destination_account_id AND credit_card_id IS NULL AND invoice_id IS NULL)
        OR (type = 'invoice_payment' AND account_id IS NOT NULL AND invoice_id IS NOT NULL
            AND destination_account_id IS NULL AND credit_card_id IS NULL)
        OR (type IN ('income', 'expense') AND destination_account_id IS NULL
            AND (
                (account_id IS NOT NULL AND credit_card_id IS NULL AND invoice_id IS NULL)
                OR (account_id IS NULL AND credit_card_id IS NOT NULL AND invoice_id IS NOT NULL)
            ))
    ),
    CHECK (
        (is_effective = 0 AND date_effective IS NULL)
        OR (is_effective = 1 AND date_effective IS NOT NULL)
    )
);

-- Evita duplicação na materialização sob demanda (lazy) de recorrências
CREATE UNIQUE INDEX uq_transactions_rule_occurrence
    ON transactions (recurrence_rule_id, occurrence_date)
    WHERE recurrence_rule_id IS NOT NULL AND occurrence_date IS NOT NULL;

-- Índices críticos para Dashboard, Extrato, Saldos, Faturas e Relatórios
CREATE INDEX idx_tx_profile_due
    ON transactions (profile_id, type, is_effective, date_due);

CREATE INDEX idx_tx_profile_transaction_date
    ON transactions (profile_id, type, is_effective, date_transaction);

CREATE INDEX idx_tx_profile_effective_date
    ON transactions (profile_id, is_effective, date_effective);

CREATE INDEX idx_tx_account_balance
    ON transactions (account_id, is_effective, type, date_due, date_effective);

CREATE INDEX idx_tx_dest_account_balance
    ON transactions (destination_account_id, is_effective, date_due, date_effective)
    WHERE destination_account_id IS NOT NULL;

CREATE INDEX idx_tx_invoice_items
    ON transactions (invoice_id, type, date_transaction)
    WHERE invoice_id IS NOT NULL;

CREATE INDEX idx_tx_category
    ON transactions (profile_id, category_id, type, date_due);

CREATE TABLE transaction_tags (
    transaction_id  INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    tag_id          INTEGER NOT NULL REFERENCES tags(id) ON DELETE RESTRICT,
    PRIMARY KEY (transaction_id, tag_id)
);

CREATE INDEX idx_transaction_tags_tag
    ON transaction_tags (tag_id, transaction_id);
```

> **Nota sobre efetivação de lançamentos de Cartão de Crédito:** compras no cartão são criadas com `is_effective = 0` (enquanto a fatura não está paga) ou marcadas como `is_effective = 1, date_effective = payment_date` quando a fatura é paga integralmente. No cálculo de relatórios com `include_pending = false`, compras de faturas já pagas entram como efetivadas; compras de faturas em aberto entram como pendentes até o pagamento da fatura.

---

### 3.6 App `budgets` — `budgets`, `budget_limit_history`, `budget_tags` e `budget_cards`

```sql
CREATE TABLE budgets (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id              INTEGER NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
    name                    VARCHAR(100) NOT NULL,
    budget_type             VARCHAR(10) NOT NULL CHECK (budget_type IN ('expense', 'income')),
    scope                   VARCHAR(20) NOT NULL CHECK (scope IN ('general', 'category', 'subcategory')),
    category_id             INTEGER NULL REFERENCES categories(id) ON DELETE RESTRICT,
    period_type             VARCHAR(10) NOT NULL DEFAULT 'monthly' CHECK (period_type IN ('monthly', 'custom')),
    start_month             CHAR(7) NULL,          -- Formato 'YYYY-MM' quando period_type = 'monthly'
    custom_start_date       DATE NULL,
    custom_end_date         DATE NULL,
    date_reference          VARCHAR(15) NOT NULL DEFAULT 'due'
                            CHECK (date_reference IN ('transaction', 'due', 'effective')),
    alert_threshold_percent INTEGER NOT NULL DEFAULT 80 CHECK (alert_threshold_percent BETWEEN 1 AND 100),
    include_in_forecast     INTEGER NOT NULL DEFAULT 0 CHECK (include_in_forecast IN (0, 1)),
    is_archived             INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
    archived_from_month     CHAR(7) NULL,          -- Preserva histórico anterior ao arquivamento
    created_at              DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at              DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (
        (scope = 'general' AND category_id IS NULL)
        OR (scope IN ('category', 'subcategory') AND category_id IS NOT NULL)
    ),
    CHECK (
        (period_type = 'monthly' AND start_month IS NOT NULL)
        OR (period_type = 'custom' AND custom_start_date IS NOT NULL AND custom_end_date IS NOT NULL
            AND custom_end_date >= custom_start_date)
    )
);

CREATE INDEX idx_budgets_profile
    ON budgets (profile_id, budget_type, period_type, is_archived);

CREATE TABLE budget_limit_history (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    budget_id             INTEGER NOT NULL REFERENCES budgets(id) ON DELETE CASCADE,
    effective_from_month  CHAR(7) NOT NULL,        -- Formato 'YYYY-MM' (ou '0000-00' para custom)
    limit_cents           INTEGER NOT NULL CHECK (limit_cents >= 0),
    created_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (budget_id, effective_from_month)
);

CREATE INDEX idx_budget_limit_lookup
    ON budget_limit_history (budget_id, effective_from_month DESC);

CREATE TABLE budget_tags (
    budget_id  INTEGER NOT NULL REFERENCES budgets(id) ON DELETE CASCADE,
    tag_id     INTEGER NOT NULL REFERENCES tags(id) ON DELETE RESTRICT,
    PRIMARY KEY (budget_id, tag_id)
);

CREATE TABLE budget_cards (
    budget_id       INTEGER NOT NULL REFERENCES budgets(id) ON DELETE CASCADE,
    credit_card_id  INTEGER NOT NULL REFERENCES credit_cards(id) ON DELETE RESTRICT,
    PRIMARY KEY (budget_id, credit_card_id)
);
```

---

### 3.7 App `reports` — `saved_filters`

```sql
CREATE TABLE saved_filters (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id          INTEGER NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
    name                VARCHAR(100) NOT NULL,
    report_type         VARCHAR(20) NOT NULL DEFAULT 'expense'
                        CHECK (report_type IN ('expense', 'income', 'cashflow', 'all')),
    filter_config_json  TEXT NOT NULL,
    is_favorite         INTEGER NOT NULL DEFAULT 0 CHECK (is_favorite IN (0, 1)),
    created_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (profile_id, name)
);

CREATE INDEX idx_saved_filters_profile
    ON saved_filters (profile_id, is_favorite, name);
```

---

## 4. Triggers de Auditoria (`updated_at`)

Embora o Django ORM atualize `updated_at` via `auto_now=True` em `.save()`, operações em lote (`QuerySet.update()`) não disparam `auto_now`. Podemos manter consistência com atualização explícita nos services ou triggers leves no SQLite (opcional via migration SQL):

```sql
CREATE TRIGGER trg_transactions_updated_at
AFTER UPDATE ON transactions
FOR EACH ROW
WHEN NEW.updated_at = OLD.updated_at
BEGIN
    UPDATE transactions SET updated_at = CURRENT_TIMESTAMP WHERE id = OLD.id;
END;
```

---

## 5. Queries Críticas (SQL SQLite)

> **Pré-condição:** Antes de executar queries mensais de saldo, fatura ou relatório, o serviço de domínio executa `RecurrenceMaterializerService.ensure_materialized(profile_id, month_end)` de forma idempotente para garantir que lançamentos fixos até `month_end` estejam presentes em `transactions`.

### 5.1 Cálculo Completo de Saldo por Conta no Mês (`desktop4.png`)
Retorna, para cada conta ativa do perfil no mês `[:month_start, :month_end]`:
`opening_balance_cents`, `income_cents`, `expense_cents`, `transfer_in_cents`, `transfer_out_cents`, `current_balance_cents` e `projected_balance_cents` (incluindo faturas em aberto vinculadas à conta padrão).

```sql
WITH account_movements AS (
    -- Entradas e saídas diretas em conta (exclui compras no cartão)
    SELECT
        t.account_id AS account_id,
        t.type,
        t.is_effective,
        COALESCE(t.date_effective, t.date_due) AS eff_date,
        t.date_due,
        CASE
            WHEN t.type = 'income' THEN t.amount_cents
            WHEN t.type IN ('expense', 'transfer', 'invoice_payment') THEN -t.amount_cents
            ELSE 0
        END AS signed_cents,
        t.amount_cents,
        'origin' AS side
    FROM transactions t
    WHERE t.profile_id = :profile_id
      AND t.credit_card_id IS NULL
      AND t.account_id IS NOT NULL

    UNION ALL

    -- Lado crédito de transferências na conta destino
    SELECT
        t.destination_account_id AS account_id,
        t.type,
        t.is_effective,
        COALESCE(t.date_effective, t.date_due) AS eff_date,
        t.date_due,
        t.amount_cents AS signed_cents,
        t.amount_cents,
        'destination' AS side
    FROM transactions t
    WHERE t.profile_id = :profile_id
      AND t.type = 'transfer'
      AND t.destination_account_id IS NOT NULL
),
unpaid_invoices_by_account AS (
    SELECT
        cc.default_payment_account_id AS account_id,
        SUM(
            MAX(
                0,
                COALESCE(inv_items.net_items_cents, 0)
                - ci.carryover_credit_cents
                - COALESCE(inv_pay.paid_cents, 0)
            )
        ) AS unpaid_invoice_cents
    FROM card_invoices ci
    INNER JOIN credit_cards cc ON cc.id = ci.credit_card_id
    LEFT JOIN (
        SELECT
            invoice_id,
            SUM(CASE WHEN type = 'expense' THEN amount_cents
                     WHEN type = 'income' THEN -amount_cents
                     ELSE 0 END) AS net_items_cents
        FROM transactions
        WHERE credit_card_id IS NOT NULL
        GROUP BY invoice_id
    ) inv_items ON inv_items.invoice_id = ci.id
    LEFT JOIN (
        SELECT invoice_id, SUM(amount_cents) AS paid_cents
        FROM invoice_payments
        GROUP BY invoice_id
    ) inv_pay ON inv_pay.invoice_id = ci.id
    WHERE cc.profile_id = :profile_id
      AND ci.status != 'paid'
      AND ci.due_date <= :month_end
    GROUP BY cc.default_payment_account_id
)
SELECT
    a.id,
    a.name,
    a.include_in_balance,
    a.is_default,
    -- Saldo inicial do mês (efetivados anteriores a month_start)
    a.initial_balance_cents + COALESCE(SUM(
        CASE WHEN m.is_effective = 1 AND m.eff_date < :month_start THEN m.signed_cents ELSE 0 END
    ), 0) AS opening_balance_cents,
    -- Receitas do mês (efetivadas + pendentes no período)
    COALESCE(SUM(
        CASE WHEN m.type = 'income' AND m.date_due BETWEEN :month_start AND :month_end
             THEN m.amount_cents ELSE 0 END
    ), 0) AS income_cents,
    -- Despesas do mês (efetivadas + pendentes no período, exclui pagamento de fatura e transferências)
    COALESCE(SUM(
        CASE WHEN m.type = 'expense' AND m.date_due BETWEEN :month_start AND :month_end
             THEN m.amount_cents ELSE 0 END
    ), 0) AS expense_cents,
    -- Transferências recebidas no mês
    COALESCE(SUM(
        CASE WHEN m.type = 'transfer' AND m.side = 'destination'
              AND m.date_due BETWEEN :month_start AND :month_end
             THEN m.amount_cents ELSE 0 END
    ), 0) AS transfer_in_cents,
    -- Transferências enviadas no mês
    COALESCE(SUM(
        CASE WHEN m.type = 'transfer' AND m.side = 'origin'
              AND m.date_due BETWEEN :month_start AND :month_end
             THEN m.amount_cents ELSE 0 END
    ), 0) AS transfer_out_cents,
    -- Saldo atual (apenas efetivados até month_end)
    a.initial_balance_cents + COALESCE(SUM(
        CASE WHEN m.is_effective = 1 AND m.eff_date <= :month_end THEN m.signed_cents ELSE 0 END
    ), 0) AS current_balance_cents,
    -- Saldo previsto (efetivados + pendentes até month_end - faturas em aberto vinculadas à conta)
    a.initial_balance_cents
    + COALESCE(SUM(
        CASE
            WHEN m.is_effective = 1 AND m.eff_date <= :month_end THEN m.signed_cents
            WHEN m.is_effective = 0 AND m.date_due <= :month_end THEN m.signed_cents
            ELSE 0
        END
    ), 0)
    - COALESCE(u.unpaid_invoice_cents, 0) AS projected_balance_cents
FROM accounts a
LEFT JOIN account_movements m ON m.account_id = a.id
LEFT JOIN unpaid_invoices_by_account u ON u.account_id = a.id
WHERE a.profile_id = :profile_id
  AND a.is_archived = 0
GROUP BY a.id
ORDER BY a.is_default DESC, a.name ASC;
```

---

### 5.2 Resumo de Cartões de Crédito, Fatura do Mês e Limite Disponível (`desktop2.png`)
Retorna para cada cartão ativo: limite, valor total em aberto (fatura atual + parcelas futuras + anteriores não pagas), limite disponível (podendo ser negativo), e resumo detalhado da fatura do mês `(reference_year, reference_month)`.

```sql
WITH invoice_totals AS (
    SELECT
        ci.id AS invoice_id,
        ci.credit_card_id,
        ci.reference_year,
        ci.reference_month,
        ci.closing_date,
        ci.due_date,
        ci.status,
        ci.carryover_credit_cents,
        COALESCE((
            SELECT SUM(CASE WHEN t.type = 'expense' THEN t.amount_cents
                            WHEN t.type = 'income' THEN -t.amount_cents
                            ELSE 0 END)
            FROM transactions t
            WHERE t.invoice_id = ci.id
              AND t.credit_card_id IS NOT NULL
        ), 0) AS gross_items_cents,
        COALESCE((
            SELECT SUM(ip.amount_cents)
            FROM invoice_payments ip
            WHERE ip.invoice_id = ci.id
        ), 0) AS paid_cents
    FROM card_invoices ci
    INNER JOIN credit_cards cc ON cc.id = ci.credit_card_id
    WHERE cc.profile_id = :profile_id
),
card_exposure AS (
    SELECT
        credit_card_id,
        SUM(
            MAX(0, gross_items_cents - carryover_credit_cents - paid_cents)
        ) AS total_open_cents
    FROM invoice_totals
    WHERE status != 'paid'
    GROUP BY credit_card_id
)
SELECT
    cc.id AS card_id,
    cc.name,
    cc.brand,
    cc.color,
    cc.credit_limit_cents,
    COALESCE(ce.total_open_cents, 0) AS open_amount_cents,
    cc.credit_limit_cents - COALESCE(ce.total_open_cents, 0) AS available_limit_cents,
    a.name AS default_account_name,
    cur.invoice_id,
    cur.closing_date,
    cur.due_date,
    COALESCE(cur.status, 'open') AS invoice_status,
    COALESCE(cur.gross_items_cents, 0) AS invoice_gross_cents,
    COALESCE(cur.carryover_credit_cents, 0) AS invoice_carryover_credit_cents,
    COALESCE(cur.paid_cents, 0) AS invoice_paid_cents,
    MAX(
        0,
        COALESCE(cur.gross_items_cents, 0)
        - COALESCE(cur.carryover_credit_cents, 0)
        - COALESCE(cur.paid_cents, 0)
    ) AS invoice_remaining_cents
FROM credit_cards cc
INNER JOIN accounts a ON a.id = cc.default_payment_account_id
LEFT JOIN card_exposure ce ON ce.credit_card_id = cc.id
LEFT JOIN invoice_totals cur
    ON cur.credit_card_id = cc.id
   AND cur.reference_year = :year
   AND cur.reference_month = :month
WHERE cc.profile_id = :profile_id
  AND cc.is_archived = 0
ORDER BY cc.is_default DESC, cc.name ASC;
```

---

### 5.3 Somatório por Categoria Pai (Consolidando Subcategorias) com Data de Referência Configurável (`desktop1.png`, `desktop3.png`, `desktop6.png`)
Agrupa despesas (ou receitas) na categoria raiz (`COALESCE(parent.id, c.id)`), ignorando transferências e pagamentos de fatura, respeitando `date_reference` (`transaction` | `due` | `effective`) e `include_pending`.

```sql
WITH filtered_tx AS (
    SELECT
        t.id,
        t.amount_cents,
        t.category_id,
        CASE :date_reference
            WHEN 'transaction' THEN t.date_transaction
            WHEN 'effective'   THEN COALESCE(t.date_effective, t.date_due)
            ELSE t.date_due
        END AS ref_date
    FROM transactions t
    WHERE t.profile_id = :profile_id
      AND t.type = :tx_type               -- 'expense' ou 'income' (nunca 'transfer' / 'invoice_payment')
      AND (:include_pending = 1 OR t.is_effective = 1)
      AND (:debit_only = 0 OR t.credit_card_id IS NULL)
)
SELECT
    root_cat.id AS category_id,
    root_cat.name AS category_name,
    root_cat.icon,
    root_cat.color,
    COUNT(ft.id) AS transaction_count,
    SUM(ft.amount_cents) AS total_cents
FROM filtered_tx ft
INNER JOIN categories c ON c.id = ft.category_id
INNER JOIN categories root_cat ON root_cat.id = COALESCE(c.parent_id, c.id)
WHERE ft.ref_date BETWEEN :date_start AND :date_end
GROUP BY root_cat.id
ORDER BY total_cents DESC;
```

---

### 5.4 Avaliação de Orçamentos Mensais com Histórico de Limites (`desktop5.png`)
Resolve o limite vigente para `:target_month` (`YYYY-MM`) via `budget_limit_history` e agrega despesas/receitas respeitando escopo (`general`, `category` + filhos, `subcategory`), tags e cartões opcionais.

```sql
WITH active_budgets AS (
    SELECT
        b.*,
        (
            SELECT blh.limit_cents
            FROM budget_limit_history blh
            WHERE blh.budget_id = b.id
              AND blh.effective_from_month <= :target_month
            ORDER BY blh.effective_from_month DESC
            LIMIT 1
        ) AS current_limit_cents
    FROM budgets b
    WHERE b.profile_id = :profile_id
      AND b.budget_type = :budget_type
      AND (
          (b.period_type = 'monthly'
           AND b.start_month <= :target_month
           AND (b.archived_from_month IS NULL OR b.archived_from_month > :target_month))
          OR (b.period_type = 'custom'
              AND b.is_archived = 0
              AND b.custom_start_date <= :month_end
              AND b.custom_end_date >= :month_start)
      )
)
SELECT
    ab.id,
    ab.name,
    ab.scope,
    ab.category_id,
    ab.alert_threshold_percent,
    ab.include_in_forecast,
    COALESCE(ab.current_limit_cents, 0) AS limit_cents,
    COALESCE(SUM(CASE WHEN t.is_effective = 1 THEN t.amount_cents ELSE 0 END), 0) AS spent_effective_cents,
    COALESCE(SUM(t.amount_cents), 0) AS spent_total_cents
FROM active_budgets ab
LEFT JOIN transactions t
    ON t.profile_id = ab.profile_id
   AND t.type = ab.budget_type
   AND (
       CASE ab.date_reference
           WHEN 'transaction' THEN t.date_transaction
           WHEN 'effective'   THEN COALESCE(t.date_effective, t.date_due)
           ELSE t.date_due
       END
   ) BETWEEN CASE WHEN ab.period_type = 'custom' THEN ab.custom_start_date ELSE :month_start END
         AND CASE WHEN ab.period_type = 'custom' THEN ab.custom_end_date ELSE :month_end END
   AND (
       ab.scope = 'general'
       OR (ab.scope = 'subcategory' AND t.category_id = ab.category_id)
       OR (ab.scope = 'category' AND t.category_id IN (
           SELECT id FROM categories WHERE id = ab.category_id OR parent_id = ab.category_id
       ))
   )
   AND (
       NOT EXISTS (SELECT 1 FROM budget_tags bt WHERE bt.budget_id = ab.id)
       OR EXISTS (
           SELECT 1 FROM budget_tags bt
           INNER JOIN transaction_tags tt ON tt.tag_id = bt.tag_id
           WHERE bt.budget_id = ab.id AND tt.transaction_id = t.id
       )
   )
   AND (
       NOT EXISTS (SELECT 1 FROM budget_cards bc WHERE bc.budget_id = ab.id)
       OR EXISTS (
           SELECT 1 FROM budget_cards bc
           WHERE bc.budget_id = ab.id AND bc.credit_card_id = t.credit_card_id
       )
   )
GROUP BY ab.id
ORDER BY CASE WHEN ab.scope = 'general' THEN 0 ELSE 1 END, ab.name ASC;
```

---

### 5.5 Classificação de Transferências (Valor Poupado vs. Retirada/Resgate)
Usada no Fluxo de Caixa e na aba `Outros` de Gráficos (`desktop3.png`):

```sql
SELECT
    COALESCE(SUM(
        CASE WHEN src.include_in_balance = 1 AND dst.include_in_balance = 0
             THEN t.amount_cents ELSE 0 END
    ), 0) AS saved_cents,
    COALESCE(SUM(
        CASE WHEN src.include_in_balance = 0 AND dst.include_in_balance = 1
             THEN t.amount_cents ELSE 0 END
    ), 0) AS withdrawal_cents,
    COALESCE(SUM(
        CASE WHEN src.include_in_balance = dst.include_in_balance
             THEN t.amount_cents ELSE 0 END
    ), 0) AS neutral_transfer_cents
FROM transactions t
INNER JOIN accounts src ON src.id = t.account_id
INNER JOIN accounts dst ON dst.id = t.destination_account_id
WHERE t.profile_id = :profile_id
  AND t.type = 'transfer'
  AND (:include_pending = 1 OR t.is_effective = 1)
  AND (
      CASE :date_reference
          WHEN 'transaction' THEN t.date_transaction
          WHEN 'effective'   THEN COALESCE(t.date_effective, t.date_due)
          ELSE t.date_due
      END
  ) BETWEEN :date_start AND :date_end;
```
