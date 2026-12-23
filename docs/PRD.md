# PRD — Minhas Finanças Desktop

> **Versão:** 1.0 (Especificação Executável para MVP + Roadmap Fase 2)  
> **Referência Visual:** `docs/refs/desktop1.png` a `docs/refs/desktop7.png`  
> **Arquitetura:** Local-First Desktop App (**PyWebView + WhiteNoise** | **Django + Django Ninja + SQLite** | **React + TypeScript + Tailwind + Shadcn/UI + Recharts**)

---

## 1. Visão Geral do Produto

O **Minhas Finanças Desktop** é uma aplicação de controle financeiro pessoal **local-first**, multi-perfil e single-user, inspirada nas telas e regras reais do aplicativo *Minhas Finanças*.

Diferente da navegação fragmentada do mobile, a versão desktop aproveita telas amplas com:
- **Sidebar fixa recolhível** com acesso instantâneo a todos os módulos e alternância de tema (claro/escuro).
- **Dashboard consolidado em grade responsiva**, combinando saldo (inicial/atual/previsto), KPIs comparativos contra o mês anterior, ranking de categorias, orçamentos com marcador temporal **"Hoje"**, recorrências, resumo de contas e fluxo de caixa.
- **Modais e painéis laterais (Drawers) de ação rápida**, eliminando navegações desnecessárias para cadastro/edição de lançamentos, pagamento de faturas e filtros avançados.
- **Atalhos de teclado globais** voltados à produtividade diária (lançamento rápido, troca de mês, busca global, navegação entre módulos).
- **Execução nativa no Windows/Linux via PyWebView** (WebView2 no Windows), sem dependência de Electron, Tauri, nuvem ou login obrigatório.

---

## 2. Princípios Arquiteturais e Escopo

### 2.1 Escopo do MVP (5 Sprints)
| Módulo | Incluído no MVP | Telas de Referência |
|---|---|---|
| **Perfis / Workspaces** (`Pessoal`, etc.) | Sim (multi-perfil desde o boot, seed `"Pessoal"`) | `desktop1.png`, `desktop7.png` |
| **Contas Bancárias e Carteiras** | Sim (saldo inicial, atual, previsto, transf. cred./deb., flags `include_in_balance`, `is_default`, arquivamento) | `desktop1.png`, `desktop4.png` |
| **Categorias, Subcategorias e Tags** | Sim (hierarquia 2 níveis + tags N:N com ícones e cores) | `desktop3.png`, `desktop5.png`, `desktop7.png` |
| **Lançamentos / Extrato** | Sim (receitas, despesas, transferências, 3 datas, efetivação, notas e anexo local) | Fluxo implícito central |
| **Recorrências (Fixas e Parceladas)** | Sim (`only_this`, `this_and_future`, `all`; parcelamento com parcela inicial > 1; fixas com materialização sob demanda) | `desktop1.png`, `desktop3.png`, `desktop7.png` |
| **Cartões de Crédito e Faturas** | Sim (fechamento `days_before_due` ou `fixed_day`, limite em aberto/disponível, pagamento integral/parcial/múltiplas contas, crédito excedente, reabrir fatura) | `desktop2.png` |
| **Orçamentos** | Sim (Despesas e Receitas; nível Geral, Categoria, Subcategoria, Tags e Cartões; mensal recorrente com histórico de limites + customizado; marcador "Hoje"; alerta %; `include_in_forecast`) | `desktop1.png`, `desktop5.png` |
| **Dashboard Consolidado** | Sim (todos os cards de `desktop1.png`, exceto caixa de IA que fica em estado "Em breve") | `desktop1.png` |
| **Gráficos e Relatórios Avançados** | Sim (abas Despesas/Receitas/Outros, ranking, evolução diária/mensal, recorrência, drill-down split Vertical/Horizontal/Donut/Lista, Filtros Avançados e Filtros Salvos) | `desktop3.png`, `desktop6.png`, `desktop7.png` |
| **Empacotamento Desktop (PyWebView)** | Sim (`desktop.py` + Waitress + WhiteNoise + React `dist/`) | Janela nativa (`desktop1.png`–`desktop7.png`) |

### 2.2 Roadmap — Fase 2 (Fora das 5 Sprints)
Os módulos abaixo **não entram no MVP**, mas têm espaço reservado na sidebar em estado **"Em breve"** (badge discreto ou item desabilitado) e arquitetura preparada para extensão futura:
1. **Multicategorias (Split de Lançamento):** dividir um único lançamento em múltiplas categorias com valores parciais.
2. **Transferências entre Perfis e Proteção por PIN:** mover valores entre perfis (ex.: Pessoal ↔ Empresa) e bloqueio local por PIN.
3. **Metas / Objetivos Financeiros** *(ícone alvo na sidebar)*: cofrinhos e acompanhamento de metas de médio/longo prazo.
4. **Calendário / Agenda Financeira** *(ícone calendário na sidebar)*: visualização mensal em grade de vencimentos e recebimentos.
5. **Investimentos / Patrimônio** *(ícone abaixo do assistente em `desktop7.png`)*: acompanhamento de ativos e rentabilidade.
6. **Controle de Empréstimos:** dinheiro emprestado a terceiros ou tomado com controle de parcelas e amortização.
7. **Assistente de IA ("Mia" / Assistente de Relatórios via LLM/MCP)** *(card em `desktop1.png` e modal em `desktop7.png`)*: tradução de linguagem natural para o JSON de filtros de relatórios e perguntas sobre saúde financeira.
8. **Ferramentas de Dados** *(ícone chave inglesa na sidebar)*: importação OFX/CSV com conciliação, exportação CSV/Excel/PDF e backup criptografado/nuvem.

---

## 3. Regras de Negócio Críticas (Invariantes do Domínio)

### 3.1 Representação Monetária (Centavos em `INTEGER`)
- **Todo valor monetário é armazenado exclusivamente em centavos como inteiro (`INTEGER` / `BigIntegerField`).**
  - Exemplo: `R$ 1.234,56` → `123456`; `-R$ 94,05` → `-9405`.
- É **proibido** usar `FLOAT`, `REAL`, `DOUBLE` ou aritmética de ponto flutuante no banco ou nos cálculos de domínio.
- Em transações (`transactions.amount_cents`) e pagamentos de fatura (`invoice_payments.amount_cents`), o valor armazenado é sempre estritamente positivo (`> 0`); o sinal contábil é derivado do campo `type` (`income`, `expense`, `transfer`, `invoice_payment`) e da conta envolvida.
- A formatação para exibição (`R$ 1.234,56`) e conversão de entrada (`input` → centavos inteiros) ocorre exclusivamente na fronteira de apresentação (Frontend).

### 3.2 Três Datas de Referência e Situação (`is_effective`)
Todo lançamento possui 3 datas distintas:
1. **`date_transaction` (Lançamento / Competência):** data real da compra ou fato gerador econômico.
2. **`date_due` (Vencimento):** data prevista para pagamento/recebimento. Para compras em cartão de crédito, corresponde à **data de vencimento da fatura** à qual a compra/parcela pertence.
3. **`date_effective` (Efetivação):** data em que o valor de fato entrou ou saiu da conta (`NULL` enquanto `is_effective = false`).

Nos relatórios, gráficos e orçamentos, o usuário escolhe a **Data de Referência**:
- `transaction`: agrupa por `date_transaction` (regime de competência).
- `due`: agrupa por `date_due` (regime de caixa/planejamento).
- `effective`: agrupa por `COALESCE(date_effective, date_due)` (data real nos efetivados, caindo para vencimento nos pendentes quando `include_pending = true`).

O filtro **`include_pending` ("Considerar Previsto")** controla se registros com `is_effective = false` entram no cálculo.

### 3.3 Saldo Atual vs. Saldo Previsto (Por Conta e Consolidado)
Para uma conta $A$ e mês selecionado $M$ (com início `month_start` e fim `month_end`):
- **Saldo Inicial do Mês ($M$):**
  $$\text{Opening}(A, M) = \text{initial\_balance\_cents}(A) + \sum_{\substack{\text{efetivados} \\ \text{ref\_date} < \text{month\_start}}} \Delta(A)$$
  onde $\Delta(A)$ soma `income` na conta $A$ e `transfer` recebidas (`destination_account_id = A`), e subtrai `expense` na conta $A$, `transfer` enviadas (`account_id = A`) e `invoice_payment` pagos pela conta $A$.
- **Saldo Atual (`current_balance_cents`):**
  Considera **apenas movimentações efetivadas** (`is_effective = true`, `credit_card_id IS NULL`) até `month_end`:
  $$\text{Current}(A, M) = \text{Opening}(A, M) + \text{Receitas}_{\text{efet}} - \text{Despesas}_{\text{efet}} - \text{PagFatura}_{\text{efet}} + \text{TransfCred}_{\text{efet}} - \text{TransfDeb}_{\text{efet}}$$
- **Saldo Previsto (`projected_balance_cents`):**
  Parte do `current_balance_cents` e incorpora:
  1. Todas as movimentações **pendentes** da conta $A$ (`is_effective = false`, `credit_card_id IS NULL`) com `date_due <= month_end` (incluindo pendências vencidas de meses anteriores ainda não efetivadas).
  2. O saldo **em aberto (não pago)** das faturas de cartões cuja conta padrão de pagamento (`default_payment_account_id`) é $A$ e cujo `due_date <= month_end`:
     $$\text{UnpaidInvoice}(I) = \max\big(0,\ \text{total\_compras}(I) - \text{estornos}(I) - \text{carryover\_credit}(I) - \text{total\_pago}(I)\big)$$
     *Nota:* Assim que a fatura é paga (parcial ou integralmente), o valor sai de `UnpaidInvoice` e entra em `PagFatura_efet`, garantindo **zero dupla dedução** entre Saldo Atual e Saldo Previsto.
- **Saldo Consolidado (Dashboard):**
  Considera exclusivamente as contas ativas com **`include_in_balance = true`**. Se houver orçamentos ativos com `include_in_forecast = true`, o saldo restante ainda não gasto desses orçamentos no mês $M$ pode ser deduzido do Saldo Previsto global (exibido de forma transparente no detalhamento do Previsto).

### 3.4 Transferências e Contas Fora do Saldo Geral (`include_in_balance`)
- Transferências entre contas são lançamentos de tipo `transfer` (registro único com `account_id` de origem e `destination_account_id` de destino, obrigatoriamente distintos).
- **Transferências NUNCA entram como receita nem como despesa nos relatórios de receitas/despesas.**
- Na tabela de **Contas** (`desktop4.png`), elas aparecem em colunas próprias (`Transf. cred.` e `Transf. deb.`), impactando o saldo de cada conta individualmente.
- **Classificação no Balanço Global conforme `include_in_balance`:**
  | Origem (`include_in_balance`) | Destino (`include_in_balance`) | Efeito no Saldo Global | Classificação |
  |---|---|---|---|
  | `True` | `True` | Neutro (`0`) | Transferência interna neutra |
  | `True` | `False` | Reduz saldo global (`-valor`) | **Valor poupado** |
  | `False` | `True` | Aumenta saldo global (`+valor`) | **Retirada / Resgate** |
  | `False` | `False` | Neutro (`0`) | Movimentação entre reservas (neutra) |

### 3.5 Cartões de Crédito, Faturas, Pagamento Parcial e Reabertura
- **Cadastro do Cartão:** nome, bandeira (`mastercard`, `visa`, `elo`, `amex`, `hipercard`, `other`), instituição/ícone, cor, limite total (`credit_limit_cents`), conta padrão de pagamento (`default_payment_account_id`), dia de vencimento (`due_day`), modalidade de fechamento (`closing_mode`: `days_before_due` padrão com `closing_days_before_due`, ou `fixed_day` com `closing_day`), `is_default`, `is_archived`.
- **Regra de Fechamento e Alocação de Compras:**
  - Para uma fatura de competência `(year, month)` com vencimento em `due_date` (dia ajustado para o último dia válido do mês):
    - Modo `days_before_due`: `closing_date = due_date - closing_days_before_due dias`.
    - Modo `fixed_day`: se `closing_day < due_day`, `closing_date` ocorre no mesmo mês do vencimento; se `closing_day >= due_day`, `closing_date` ocorre no mês anterior (ex.: fechamento `25/12`, vencimento `20/01` como no Mercado Pago em `desktop2.png`).
  - **Regra de corte:** compra realizada **estritamente antes** da `closing_date` (`date_transaction < closing_date`) entra na fatura atual; compra realizada **no dia exato do fechamento ou depois** (`date_transaction >= closing_date`) entra na **próxima fatura**.
- **Ciclo de Vida da Fatura:**
  - `open` (Aberta): fatura em andamento antes do fechamento (ou reaberta manualmente).
  - `closed` (Fechada): atingiu/passou da data de fechamento e possui saldo em aberto (`paid_cents < net_due_cents`).
  - `partially_paid` (Parcialmente paga): recebeu ao menos um pagamento, mas `0 < paid_cents < net_due_cents`.
  - `paid` (Paga): `paid_cents >= net_due_cents` (permite pagamento antecipado mesmo antes da data de fechamento, conforme Nubank em `desktop2.png`).
- **Pagamentos Parciais, Múltiplas Contas e Excedente:**
  - Uma fatura pode receber **um ou mais registros** de pagamento (`invoice_payments`), cada um podendo debitar de uma **conta bancária diferente** e em datas distintas.
  - Cada pagamento gera automaticamente uma transação de débito na conta bancária escolhida (`type = 'invoice_payment'`, `is_effective = true`), que reduz o saldo da conta e aparece no extrato dela, mas **é excluída de relatórios de despesas** para impedir dupla contagem (os itens da fatura já são as despesas).
  - **Pagamento excedente:** se `total_pago > (compras - estornos - carryover_credit)`, o valor excedente é registrado automaticamente como **`carryover_credit_cents`** na fatura do mês seguinte, abatendo o valor líquido a pagar dela.
- **Reabrir Fatura:**
  - Disponível em faturas `paid` ou `closed`/`partially_paid` com pagamento registrado.
  - Executa atomicamente: remove os registros de `invoice_payments` e suas transações `invoice_payment` vinculadas (restaurando o saldo das contas bancárias), reverte eventual `carryover_credit_cents` propagado para a fatura seguinte e retorna o status da fatura para `open`, liberando edição/exclusão segura dos lançamentos daquela fatura.
- **Limite Em Aberto e Limite Disponível:**
  - `open_amount_cents` ("Em aberto"): soma do saldo não pago de todas as faturas (anteriores fechadas + atual + parcelas futuras já lançadas).
  - `available_limit_cents` ("Limite disp.") = `credit_limit_cents - open_amount_cents`. Pode ser negativo (exibido em vermelho, como `-R$ 94,05` em `desktop2.png`).
  - A barra de progresso do cartão exibe visualmente dois segmentos: consumo da fatura do mês atual (cor cheia) + consumo comprometido em faturas futuras/outras abertas (tom mais claro).

### 3.6 Recorrências (Fixas vs. Parceladas vs. Variáveis)
Todo lançamento possui `recurrence_type`:
- `variable`: lançamento avulso único.
- `installment`: compra/receita parcelada em $N$ vezes.
  - Permite informar **parcela inicial $\ge 1$** (ex.: cadastrar a partir da parcela `3/12`, gerando imediatamente as parcelas 3 até 12 no banco).
  - Em cartões de crédito, cada parcela é alocada sequencialmente nas faturas mensais consecutivas.
  - O valor informado pode ser o **valor da parcela** (ou valor total dividido igualmente com eventual centavo de arredondamento ajustado na 1ª parcela gerada — sem perda de centavos).
- `fixed`: receita ou despesa fixa recorrente (mensal, semanal, quinzenal, diária ou anual, com `end_date` opcional).
  - Armazenada como regra mestre em `recurrence_rules` e **materializada sob demanda (lazy)** na tabela `transactions` sempre que o usuário consulta/navega para um mês futuro.
  - Alterar o valor/descrição de um mês específico (`only_this`) grava `is_recurrence_override = true` naquela instância sem alterar histórico passado nem meses futuros.
- **Escopos de Edição e Exclusão (`scope`):**
  - `only_this`: altera/exclui somente a ocorrência selecionada (se `fixed` e excluída, grava registro em `recurrence_exceptions` para não ser rematerializada).
  - `this_and_future`: encerra a regra original no período anterior (preservando histórico) e aplica alterações a partir da ocorrência atual em diante (ou remove ocorrências futuras).
  - `all`: aplica alteração/exclusão a toda a série vinculada à `recurrence_rule_id` (com alerta na UI caso existam ocorrências já efetivadas ou em faturas pagas).

### 3.7 Orçamentos
- **Tipos:** `expense` (Despesas) e `income` (Receitas), separados em abas como em `desktop5.png`.
- **Escopos:**
  - `general` ("Orçamento geral"): abrange todas as transações do tipo no perfil.
  - `category`: abrange a categoria selecionada **e automaticamente todas as suas subcategorias**.
  - `subcategory`: abrange especificamente a subcategoria escolhida (ex.: *Delivery*, *Mercado* em `desktop1.png`).
  - Filtros adicionais opcionais: **Tags** específicas e (para despesas) **Cartões de crédito** específicos.
- **Vigência e Histórico de Limites:**
  - `monthly`: inicia em `start_month` (`YYYY-MM`) e repete automaticamente todos os meses até ser alterado ou arquivado (`archived_from_month`). Alterar o limite cria/atualiza um registro em `budget_limit_history` com `effective_from_month`, preservando intactos os limites dos meses anteriores.
  - `custom`: intervalo livre `[custom_start_date, custom_end_date]`.
- **Cálculos por Linha (`desktop5.png`):**
  - `limit_cents` (Orçamento), `spent_effective_cents` (Realizado efetivado), `spent_total_cents` (Efetivado + Pendente).
  - `current_balance_cents` = `limit_cents - spent_effective_cents`.
  - `projected_balance_cents` = `limit_cents - spent_total_cents`.
  - `utilization_percent` = `(spent_total_cents / limit_cents) * 100` (se `limit_cents == 0` e gasto > 0, exibe `100%` em vermelho conforme *Orçamento geral* em `desktop5.png`).
  - **Alerta visual:** ao atingir `alert_threshold_percent` (padrão 80%), barra muda para amarelo/âmbar; ao ultrapassar 100%, muda para vermelho.
  - **Marcador "Hoje" (`desktop1.png`):** no mês corrente, linha vertical tracejada na posição `(dia_atual / dias_no_mes) * 100%`.

---

## 4. Arquitetura de UX Desktop (Adaptação Mobile → Desktop)

### 4.1 Shell Global Persistente
- **Sidebar Esquerda Fixa** (240px expandida / 64px recolhida com tooltips):
  - **Grupo Principal (MVP):**
    1. Dashboard (`/`)
    2. Contas (`/accounts`)
    3. Lançamentos (`/transactions`)
    4. Cartões de Crédito (`/cards`)
    5. Orçamentos (`/budgets`)
    6. Relatórios Avançados (`/reports`)
    7. Gráficos (`/analytics`)
    8. Categorias (`/categories`)
    9. Tags (`/tags`)
  - **Grupo Fase 2 (visíveis com badge "Em breve" / desabilitados):** Metas, Calendário, Assistente IA, Investimentos, Ferramentas.
  - **Rodapé da Sidebar:** Configurações (`/settings`), Toggle Tema Claro/Escuro, Botão de Recarregar/Revalidar Cache.
- **Topbar Contextual (56px):**
  - Botão toggle da sidebar + Logo `minhasfinanças`.
  - Busca rápida global (quando aplicável, ex.: Contas/Lançamentos) + Seletor de Mês `< Mês / Ano >` (com botão "Hoje" ao clicar no título).
  - Botão primário **`+`** (abre menu/modal rápido: Nova Despesa, Nova Receita, Nova Transferência, Despesa no Cartão).
  - Seletor de Perfil (`Pessoal` ▾ com opção "+ Novo perfil" e "Gerenciar perfis").

### 4.2 Mapeamento de Telas (Mobile → Desktop)
| Tela | Adaptação Desktop | Referência |
|---|---|---|
| **Dashboard (`/`)** | Grid assimétrico de 3 colunas em telas `>= 1280px`: Coluna Principal (Card Timeline Saldo Inicial/Atual/Previsto + Card Ranking Categorias + 4 KPI Cards com badge `% vs. mês anterior` + Tabela Resumo de Contas) + Coluna Direita (Card Orçamentos com linha "Hoje" + Card Donut Despesas por Recorrência + Card Fluxo de Caixa). Clique em qualquer card/categoria abre drill-down contextual. | `desktop1.png` |
| **Contas (`/accounts`)** | Tabela densa em largura total com colunas: Descrição (ícone banco + badge verde na conta padrão), Saldo inicial, Receitas, Despesas, Transf. cred., Transf. deb., Saldo, Previsto e Ações (`...`: Editar, Ver extrato, Ajustar saldo, Arquivar). Barra flutuante inferior fixa com totais (`+ Efetivadas`, `- Efetivadas`, `Saldo`, `Previsto`). Criação/Edição via **Modal**. | `desktop4.png` |
| **Lançamentos (`/transactions`)** | Layout Master-Detail / Tabela de alta densidade com filtros inline no topo (busca, tipo, conta/cartão, categoria, situação, recorrência, tag), seleção em lote (efetivar/excluir), clique rápido no ícone de check para alternar efetivação (`is_effective`), visualização de clipe para anexos locais e **Drawer lateral** para criação/edição/detalhes completos (3 datas, recorrência, notas, upload/preview de comprovante). | Fluxo core |
| **Cartões (`/cards`)** | Grid de cards em 3 colunas (responsivo para 2 em telas médias), exibindo Limite, Em aberto, Limite disponível, barra dupla, Conta vinculada, Fechamento, Vencimento, valor e badge de status da fatura (`Aberta`, `Fechada`, `Parcial`, `Paga`) e botões rápidos (`+` nova despesa, lista de itens da fatura em **Drawer/Sub-rota**, `Registrar pagamento` via Modal com suporte a pagamento parcial, `Reabrir fatura`). Barra flutuante inferior com totais consolidados. | `desktop2.png` |
| **Orçamentos (`/budgets`)** | Abas `Despesas` e `Receitas`. Tabela com Descrição, Orçamento, Realizado, Saldo atual, Barra de Utilização %, Saldo previsto e Ações (Tags/Filtros, Ver lançamentos filtrados, Editar limite a partir do mês atual, Arquivar). | `desktop5.png` |
| **Gráficos (`/analytics`)** | Abas `Despesas`, `Receitas`, `Outros` (Fluxo de caixa / Poupança). Grid 2x2: Ranking categorias (barras + lista clicável), Evolução por Categoria (seletor categoria + toggle `Subcategorias` + toggle `Diário/Mensal` com gráfico de área), Despesas por Recorrência (donut) e Despesas por Categoria (donut + lista). Botão expandir em cada card leva ao Drill-down. | `desktop3.png` |
| **Relatório Detalhado (`/reports/detail`)** | Layout Split 35% / 65%: Tabela lateral com categorias/subcategorias e totais + Área principal com alternador `Vertical` / `Horizontal` / `Donut` / `Lista`. | `desktop6.png` |
| **Relatórios Avançados (`/reports`)** | Abas `Filtro` e `Filtros salvos`. Formulário em 2 colunas (Período, Data de referência `Lançamento`/`Vencimento`/`Efetivação`, Situação `Todas`/`Efetivadas`/`Pendentes`, Recorrência, Ordenação, Agrupar por `Nenhum`/`Categoria`/`Subcategoria`/`Conta`/`Cartão`, Tipo de gráfico, multi-selects de Categorias, Tags, Contas, Cartões e checkbox `Apenas despesas de débito`). Botões no topo: `Filtrar`, `Salvar filtro` e `Assistente` (badge "Em breve — Fase 2"). | `desktop7.png` |
| **Categorias (`/categories`) & Tags (`/tags`)** | Gestão em árvore expansível (Categoria Pai → Subcategorias) com picker de ícone/cor e abas Despesas/Receitas; Tags em grid/tabela com cor e contador de lançamentos. | Sidebar |
| **Configurações (`/settings`)** | Gestão de Perfis, caminho do banco SQLite/anexos, tema padrão e tabela de referência de atalhos de teclado. | Sidebar |

### 4.3 Atalhos de Teclado Globais
Os atalhos são desabilitados automaticamente quando o foco está em `input`, `textarea` ou `select` (exceto `Escape` e `Ctrl/Cmd + Enter`):
| Atalho | Ação |
|---|---|
| `N` | Abrir modal rápido de **Novo Lançamento** (Despesa por padrão) |
| `Shift + I` | Novo lançamento pré-selecionado como **Receita** |
| `Shift + T` | Novo lançamento pré-selecionado como **Transferência** |
| `Shift + C` | Nova **Despesa no Cartão de Crédito** |
| `[` ou `Alt + ←` | Navegar para o **mês anterior** |
| `]` ou `Alt + →` | Navegar para o **próximo mês** |
| `T` | Voltar para o **mês atual (Hoje)** |
| `/` ou `Ctrl + K` | Focar na **busca rápida** / paleta de comandos |
| `G` depois `D` / `A` / `L` / `C` / `B` / `R` | Ir para **D**ashboard / Cont**a**s / **L**ançamentos / **C**artões / Orçamentos (**B**udgets) / **R**elatórios |
| `Ctrl + Enter` | Salvar formulário/modal aberto |
| `Esc` | Fechar modal, drawer ou limpar busca |

---

## 5. Requisitos Não-Funcionais e Empacotamento Desktop

1. **Desempenho Local:**
   - Tempo de resposta da API local `< 100ms` (p95) para consultas mensais em bases com até 50.000 lançamentos, apoiado por índices compostos em SQLite e `PRAGMA journal_mode=WAL`.
   - Zero queries N+1 no backend (`select_related` / `prefetch_related` obrigatórios).
2. **Integridade de Dados:**
   - `PRAGMA foreign_keys=ON` garantido em toda conexão SQLite via signal `connection_created`.
   - `on_delete=models.PROTECT` em todas as referências de negócio (`Profile`, `Account`, `Category`, `CreditCard`, `CardInvoice`).
   - Operações compostas (pagamento de fatura, reabertura de fatura, edição `this_and_future`, geração de parcelas) sempre dentro de `transaction.atomic()`.
3. **Execução Desktop (`desktop.py`):**
   - Em desenvolvimento: `task backend` (`manage.py runserver 127.0.0.1:8000`) + `npm run dev` (Vite HMR em `5173` com proxy `/api` e `/media/attachments` para `8000`).
   - Em modo desktop local: `python desktop.py` executa `migrate` automático se necessário, busca uma porta livre em `127.0.0.1`, sobe o servidor WSGI **Waitress** em thread daemon servindo a API Django Ninja e o build estático `frontend/dist` via **WhiteNoise**, e abre a janela nativa via **PyWebView** (`1366x860`, mínimo `1024x680`, título `"Minhas Finanças"`).
4. **Anexos Locais:**
   - Salvos em `data/attachments/<profile_id>/<YYYY>/<MM>/<uuid>_<filename_sanitizado>`.
   - Limite padrão de 10 MB por arquivo; extensões permitidas: `pdf`, `png`, `jpg`, `jpeg`, `webp`.
   - Servidos com segurança por endpoint autenticado localmente (`GET /api/v1/transactions/{id}/attachment`) sem expor paths arbitrários do sistema de arquivos.
5. **Qualidade de Código:**
   - Backend: Poetry, Ruff (`line-length = 79`, aspas simples, regras `E, F, I`), Taskipy, Pytest (`coverage >= 80%` nas regras financeiras críticas).
   - Frontend: TypeScript strict mode (`tsc --noEmit`), ESLint, Vite production build limpo.
