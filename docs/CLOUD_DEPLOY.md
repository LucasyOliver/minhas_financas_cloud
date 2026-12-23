# Guia Definitivo de Deploy — Google Cloud Run (US$ 0,00/mês)

Este guia mostra passo a passo como colocar o **Minhas Finanças Cloud** no ar em produção com **HTTPS nativo**, **autenticação por sessão segura**, **banco PostgreSQL gerenciado** e **armazenamento de comprovantes e backups em nuvem**, mantendo o custo efetivo em **US$ 0,00/mês** dentro do *Always Free Tier*.

---

## Arquitetura e por que custa US$ 0,00/mês

```mermaid
flowchart LR
    U["Android PWA / Navegador (HTTPS)"] --> CR["Google Cloud Run (us-central1, 512Mi, min=0, max=1)"]
    CR -->|"DATABASE_URL (SSL)"| PG["Neon PostgreSQL Free (500 MB)"]
    CR -->|"ADC nativo (sem chave JSON)"| GCS["Google Cloud Storage (us-central1, 5 GB Standard)"]
```

Para uso pessoal (1 usuário acessando pelo celular e computador), o consumo real fica muito abaixo das cotas permanentes gratuitas de cada serviço:

| Componente | Provedor / Região | Limite *Always Free Tier* | Configuração neste projeto | Custo mensal estimado |
|---|---|---|---|---|
| **Aplicação Web + API** | Google Cloud Run (`us-central1`) | `2.000.000` req/mês · `180.000` vCPU-s · `360.000` GiB-s · `1 GB` saída NA | `--min-instances 0 --max-instances 1 --memory 512Mi --cpu 1 --concurrency 20` | **US$ 0,00** |
| **Comprovantes e Backups** | Google Cloud Storage (`us-central1`, Standard) | `5 GB` armazenamento · `5.000` ops Classe A · `50.000` ops Classe B | Prefixo `attachments/` e `backups/` via ADC | **US$ 0,00** |
| **Banco de Dados** | Neon PostgreSQL Free *(ou Supabase Free)* | `500 MB` storage · scale-to-zero automático (sem cartão de crédito) | `DATABASE_URL` com `sslmode=require` | **US$ 0,00** |
| **Build e Registro** | Cloud Build + Artifact Registry | `2.500` min/mês de build · `0,5 GB` no Artifact Registry | Multi-stage `Dockerfile` enxuto + limpeza de imagens antigas | **US$ 0,00** |

### Por que evitar Cloud SQL e VMs Compute Engine?

- **Cloud SQL (PostgreSQL):** não faz parte do *Always Free Tier* do Google Cloud e custa em torno de **US$ 10 a US$ 15/mês** mesmo na menor máquina (`db-f1-micro`).
- **VM Compute Engine (`e2-micro`) com IPv4 externo:** além de exigir manutenção manual de sistema operacional, Nginx, Certbot/SSL e firewall, endereços IPv4 públicos externos não cobertos geram custo recorrente (~**US$ 3,60/mês**).
- Com **Cloud Run (`--min-instances 0`) + Neon Free + GCS Free**, o contêiner hiberna automaticamente quando você não está usando (cold start rápido de poucos segundos), entrega **HTTPS gerenciado pela Google** e mantém **custo zero**.

---

## Pré-requisitos

- Conta no [Neon](https://neon.tech) *(ou [Supabase](https://supabase.com))* para o banco PostgreSQL gratuito.
- Conta no [Google Cloud](https://cloud.google.com) com [Google Cloud CLI (`gcloud`)](https://cloud.google.com/sdk/docs/install) instalado localmente.
- Este repositório clonado na sua máquina (`minhas_financas_cloud`).

---

## Passo 1 — Criar PostgreSQL Grátis no Neon (ou Supabase)

### Opção recomendada: Neon (sem cartão de crédito)

1. Acesse [console.neon.tech](https://console.neon.tech) e faça login (pode usar sua conta GitHub ou Google).
2. Clique em **New Project**:
   - **Project name:** `minhas-financas`
   - **Postgres version:** `16` ou `17`
   - **Cloud provider / Region:** prefira uma região nos EUA próxima a `us-central1` (ex.: **AWS US East (Ohio) `us-east-2`** ou **US East (N. Virginia) `us-east-1`**) para menor latência com o Cloud Run.
3. Na tela inicial do projeto, clique em **Connect** e copie a **Connection String** (com **Connection pooling** desmarcado ou marcado — ambos funcionam com `psycopg 3`). Ela terá este formato:

   ```text
   postgresql://neondb_owner:SUA_SENHA@ep-exemplo-123456.us-east-2.aws.neon.tech/neondb?sslmode=require
   ```

4. Guarde essa string com segurança — ela será usada na variável `DATABASE_URL` no Passo 3.

> **Alternativa (Supabase Free):** crie um projeto gratuito em [supabase.com](https://supabase.com), acesse **Connect → Session Pooler** (recomendado para IPv4 no Cloud Run) e copie a URI `postgresql://...?sslmode=require`.

---

## Passo 2 — Configurar o Google Cloud (`gcloud` CLI)

### 2.1 Autenticar e criar/selecionar o projeto

```bash
gcloud auth login

# Escolha um ID único globalmente para seu projeto no GCP
export PROJECT_ID="minhas-financas-cloud-01"

# Crie o projeto (ou pule esta linha se já tiver um projeto pronto)
gcloud projects create "$PROJECT_ID" --name="Minhas Finanças Cloud"

# Defina o projeto como padrão na CLI
gcloud config set project "$PROJECT_ID"
```

### 2.2 Vincular faturamento e criar alerta de orçamento de US$ 1/mês

O Google Cloud exige uma conta de faturamento vinculada ao projeto para habilitar o Cloud Run (mesmo usando apenas o *Always Free Tier*). Para **proteção total** contra qualquer uso inesperado:

1. No [Console do Google Cloud](https://console.cloud.google.com/billing), vincule sua conta de faturamento ao projeto `$PROJECT_ID`.
2. Acesse **Faturamento → Orçamentos e alertas → Criar orçamento**:
   - **Escopo:** apenas o projeto `minhas-financas-cloud-01`
   - **Valor alvo:** **`US$ 1,00`** por mês
   - **Limites de alerta:** `50%` (US$ 0,50), `90%` (US$ 0,90) e `100%` (US$ 1,00) com envio por e-mail.

### 2.3 Habilitar as APIs necessárias

```bash
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  storage.googleapis.com
```

### 2.4 Criar o bucket GCS gratuito em `us-central1` e liberar permissão ao Cloud Run

> **Importante:** a franquia gratuita de `5 GB` do Google Cloud Storage só se aplica às regiões elegíveis nos EUA (`us-central1`, `us-west1`, `us-east1`). Usar `us-central1` mantém o bucket e o Cloud Run na mesma região (latência mínima e tráfego interno sem custo).

```bash
# Nome do bucket deve ser único globalmente
export BUCKET_NAME="minhas-financas-files-${PROJECT_ID}"

gcloud storage buckets create "gs://${BUCKET_NAME}" \
  --location=us-central1 \
  --uniform-bucket-level-access
```

Conceda permissão `roles/storage.objectAdmin` **somente nesse bucket** para a *Service Account* padrão usada pelo Cloud Run (isso habilita **Application Default Credentials — ADC**, eliminando a necessidade de baixar ou armazenar arquivos JSON de chave!):

```bash
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')

gcloud storage buckets add-iam-policy-binding "gs://${BUCKET_NAME}" \
  --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" \
  --role="roles/storage.objectAdmin"
```

---

## Passo 3 — Gerar `SECRET_KEY` Forte e Fazer o Deploy em 1 Comando

Dentro da raiz do repositório `minhas_financas_cloud`, prepare as variáveis no seu terminal:

```bash
# 1. Gere uma SECRET_KEY criptograficamente forte
export SECRET_KEY=$(python3 -c "import secrets; print(secrets.token_urlsafe(50))")

# 2. Cole a DATABASE_URL copiada do Neon no Passo 1
export DATABASE_URL="postgresql://neondb_owner:SUA_SENHA@ep-xxxx.us-east-2.aws.neon.tech/neondb?sslmode=require"

# 3. Defina o usuário e senha iniciais do seu acesso pessoal
export ADMIN_USERNAME="lucas"
read -s -p "Digite a senha inicial do admin (mín. 8 caracteres): " ADMIN_PASSWORD
echo
export ADMIN_PASSWORD
```

Agora faça o build e o deploy completos no Google Cloud Run em **1 único comando**:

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
  --set-env-vars "DEBUG=False,AUTH_REQUIRED=True,DATABASE_URL=${DATABASE_URL},GCS_BUCKET_NAME=${BUCKET_NAME},SECRET_KEY=${SECRET_KEY},ALLOWED_HOSTS=.run.app,CSRF_TRUSTED_ORIGINS=https://*.run.app,ADMIN_USERNAME=${ADMIN_USERNAME},ADMIN_PASSWORD=${ADMIN_PASSWORD}"
```

### O que acontece automaticamente durante o deploy e no primeiro boot

1. O Cloud Build compila o `Dockerfile` multi-stage:
   - **Stage 1 (`node:22-alpine`):** executa `npm ci` e `npm run build` gerando `frontend/dist/`.
   - **Stage 2 (`python:3.13-slim`):** instala apenas dependências principais via Poetry, copia `backend/` e `frontend/dist/`, cria o usuário não-root `appuser` e configura o `entrypoint.sh`.
2. Ao iniciar o contêiner, o `entrypoint.sh` executa:
   - `python backend/manage.py migrate --noinput` (cria/atualiza as tabelas no PostgreSQL);
   - `python backend/manage.py ensure_admin` (cria seu usuário administrador de forma idempotente se ainda não existir);
   - `gunicorn core.wsgi:application --chdir backend --bind 0.0.0.0:8080 --workers 1 --threads 4 --timeout 120`.
3. Ao final, o `gcloud` imprime a URL HTTPS do seu aplicativo, por exemplo:

   ```text
   Service URL: https://minhas-financas-xxxxxxxxxx-uc.a.run.app
   ```

Valide rapidamente a saúde da aplicação e a conexão com o PostgreSQL:

```bash
curl -s https://minhas-financas-xxxxxxxxxx-uc.a.run.app/api/v1/health
```

*(A resposta esperada é JSON com `"status": "ok"` e `"db_journal_mode": "postgresql"`.)*

### Dica de segurança após o primeiro login (recomendado!)

Assim que você abrir a URL no navegador e confirmar que o login funcionou:

1. **Remova `ADMIN_PASSWORD` das variáveis de ambiente do Cloud Run** para que a senha em texto claro não fique guardada na configuração do serviço (o usuário já está persistido com hash seguro PBKDF2 no PostgreSQL):

   ```bash
   gcloud run services update minhas-financas \
     --region us-central1 \
     --remove-env-vars ADMIN_PASSWORD
   ```

2. Sempre que quiser alterar sua senha no futuro, basta usar a própria tela **Configurações → Segurança** dentro do aplicativo (não é necessário recolocar `ADMIN_PASSWORD` nas env vars).
3. *(Opcional — endurecimento extra)* Você também pode armazenar `SECRET_KEY` e `DATABASE_URL` no **Google Secret Manager** (6 versões ativas gratuitas/mês) e referenciá-los via `--set-secrets`.

---

## Passo 4 — Instalar no Android e PC (PWA HTTPS Nativo em 1 Toque)

Como o Cloud Run já entrega `https://minhas-financas-xxxx.run.app` com certificado TLS/SSL oficial da Google:

### No Android (Google Chrome)

1. Abra a URL `https://minhas-financas-xxxx.run.app` no **Google Chrome** do celular (funciona em 4G/5G ou qualquer Wi-Fi).
2. Faça login com seu usuário e senha.
3. Toque no menu **`⋮`** (canto superior direito) e escolha **"Instalar aplicativo"** (ou **"Adicionar à tela inicial"**).
4. Pronto! O **Minhas Finanças** será instalado como PWA nativo em tela cheia — **ZERO `chrome://flags`**, sem precisar de cabo USB nem PC ligado.

### No PC (Ubuntu / Windows — Chrome, Edge ou Brave)

1. Abra a URL HTTPS no navegador e faça login.
2. Clique no ícone de **instalação (computador com seta)** na extremidade direita da barra de endereços (ou no menu do navegador → **"Salvar e compartilhar → Instalar Minhas Finanças"**).
3. O aplicativo abrirá em janela dedicada e poderá ser fixado no Dock ou na Barra de Tarefas.

---

## Passo 5 — Trazer seus Dados do Ubuntu Desktop para o Google Cloud

Se você já utiliza o **Minhas Finanças Desktop** (`v1.0.0-desktop`) no Ubuntu ou Windows, a migração completa dos seus dados para o PostgreSQL + Google Cloud Storage é feita em **2 passos simples**:

### Opção 1 — Pela interface Web (recomendado)

1. **No app Desktop (Ubuntu/Windows):**
   - Acesse **Configurações → Backup e Restauração**;
   - Clique em **"Baixar Backup (.zip)"** para salvar seu snapshot completo (banco SQLite + todos os comprovantes).
2. **No app Cloud Run (navegador):**
   - Faça login em `https://minhas-financas-xxxx.run.app`;
   - Acesse **Configurações → Backup e Restauração**;
   - Clique em **"Restaurar de arquivo (.zip)"** e selecione o arquivo `.zip` exportado do Desktop.

O backend converte automaticamente o backup SQLite do Desktop para o PostgreSQL em uma única transação atômica:

- Valida assinatura SQLite, `PRAGMA integrity_check` e checksum SHA-256;
- Salva automaticamente um backup preventivo `pre_restore_*.zip` no GCS antes de sobrescrever;
- Preserva seus usuários de login (`django.contrib.auth`);
- Importa **todas as 16 tabelas de domínio** (perfis, contas, categorias/subcategorias, tags, cartões, faturas, recorrências, exceções, lançamentos, pagamentos de fatura, orçamentos, histórico de limites e filtros salvos) mantendo IDs originais e ressincronizando todas as *sequences* do PostgreSQL;
- Envia automaticamente todos os comprovantes (`attachments/`) para o bucket **Google Cloud Storage**.

### Opção 2 — Via linha de comando (CLI)

Se preferir importar diretamente pelo terminal local apontando para seu banco Neon e bucket GCS:

```bash
DATABASE_URL="postgresql://..." \
GCS_BUCKET_NAME="${BUCKET_NAME}" \
poetry run python backend/manage.py import_desktop_backup /caminho/para/backup_desktop.zip
```

---

## Passo 6 — Atualizar o Deploy, Manter Custo Zero e Testar com Docker

### 6.1 Como atualizar o aplicativo após novas mudanças

Quando houver atualizações no repositório `minhas_financas_cloud`, basta executar:

```bash
git pull origin main
gcloud run deploy minhas-financas --source . --region us-central1
```

> Ao omitir `--set-env-vars`, o Cloud Run **preserva automaticamente** todas as variáveis de ambiente configuradas anteriormente (`DATABASE_URL`, `SECRET_KEY`, `GCS_BUCKET_NAME`, etc.).

### 6.2 Manter o Artifact Registry abaixo de 500 MB (Always Free)

Cada `--source .` gera uma nova imagem no repositório `cloud-run-source-deploy` do Artifact Registry. Para garantir que imagens antigas não ultrapassem o limite gratuito de `0,5 GB`, liste e remova versões antigas periodicamente:

```bash
gcloud artifacts docker images list \
  us-central1-docker.pkg.dev/${PROJECT_ID}/cloud-run-source-deploy/minhas-financas \
  --include-tags
```

*(Dica: você também pode configurar uma **Política de Limpeza** no Artifact Registry para manter apenas as últimas 2 versões automaticamente.)*

### 6.3 Testar o contêiner localmente com Docker

Antes de subir uma nova versão para o Cloud Run, você pode compilar e testar a imagem exatamente como ela rodará em produção:

1. **Compilar a imagem multi-stage:**

   ```bash
   docker build -t minhas-financas-cloud:local .
   ```

2. **Executar localmente com SQLite (porta `8080`):**

   > Como `http://127.0.0.1:8080` local não usa HTTPS, defina `SESSION_COOKIE_SECURE=False` e `CSRF_COOKIE_SECURE=False` apenas nesse teste local para permitir login via HTTP.

   ```bash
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

   Acesse `http://127.0.0.1:8080`, entre com `admin` / `admin1234` e verifique `http://127.0.0.1:8080/api/v1/health`.

3. **Testar localmente já conectado ao PostgreSQL Neon:**

   ```bash
   docker run --rm -p 8080:8080 \
     -e DEBUG=False \
     -e AUTH_REQUIRED=True \
     -e DATABASE_URL="${DATABASE_URL}" \
     -e SECRET_KEY=dev-docker-secret-key-local \
     -e ALLOWED_HOSTS=localhost,127.0.0.1 \
     -e CSRF_TRUSTED_ORIGINS=http://localhost:8080,http://127.0.0.1:8080 \
     -e SESSION_COOKIE_SECURE=False \
     -e CSRF_COOKIE_SECURE=False \
     -e ADMIN_USERNAME=admin \
     -e ADMIN_PASSWORD=admin1234 \
     minhas-financas-cloud:local
   ```

---

## Referência Rápida de Variáveis de Ambiente

| Variável | Obrigatória no Cloud Run? | Padrão local | Descrição |
|---|---|---|---|
| `DEBUG` | Sim (`False`) | `True` | Desabilita modo debug e ativa cookies `Secure` por padrão |
| `SECRET_KEY` | Sim | chave dev | Chave criptográfica do Django para sessões e tokens CSRF |
| `AUTH_REQUIRED` | Sim (`True`) | `True` | Exige login por sessão em toda a API `/api/v1/*` (exceto `/health` e `/auth/*`) |
| `DATABASE_URL` | Sim | *(vazio → SQLite)* | URI PostgreSQL (`postgresql://...?sslmode=require`) do Neon ou Supabase |
| `DATABASE_SSL_REQUIRE` | Não | `not DEBUG` | Força SSL na conexão PostgreSQL |
| `GCS_BUCKET_NAME` | Recomendado | *(vazio → disco local)* | Nome do bucket GCS para persistir comprovantes e backups fora do contêiner |
| `ALLOWED_HOSTS` | Sim (`.run.app`) | `127.0.0.1,localhost,testserver` | Domínios autorizados pelo Django |
| `CSRF_TRUSTED_ORIGINS` | Sim (`https://*.run.app`) | inclui `localhost` e `*.run.app` | Origens confiáveis para validação CSRF |
| `SESSION_COOKIE_SECURE` | Não (`True` automático) | `not DEBUG` | Exige HTTPS para cookie de sessão (`False` apenas em Docker HTTP local) |
| `CSRF_COOKIE_SECURE` | Não (`True` automático) | `not DEBUG` | Exige HTTPS para cookie CSRF (`False` apenas em Docker HTTP local) |
| `SESSION_COOKIE_AGE` | Não | `1209600` (14 dias) | Duração da sessão autenticada em segundos |
| `ADMIN_USERNAME` | Apenas 1º boot | *(vazio)* | Usuário criado pelo comando idempotente `ensure_admin` |
| `ADMIN_PASSWORD` | Apenas 1º boot | *(vazio)* | Senha inicial do admin (remova das env vars após o primeiro login) |
| `ADMIN_EMAIL` | Não | *(vazio)* | E-mail opcional do superusuário criado pelo `ensure_admin` |
