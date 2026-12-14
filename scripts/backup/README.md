# Backup Quinzenal Automático (Supabase → Google Drive)

Pipeline automático no **GitHub Actions** ([`supabase-backup.yml`](../../.github/workflows/supabase-backup.yml)) que executa nos dias **1 e 15 de cada mês às 03h00 (BRT)** (e manualmente via `workflow_dispatch`):

1. Conecta no Supabase Postgres 17 via **Session Pooler URI** (`pg_dump --schema=public`).
2. Comprime (`gzip -9`) e criptografa com **AES-256-CBC (PBKDF2-SHA256, 100k iterações)**.
3. Valida o round-trip de descriptografia ainda no runner.
4. Envia para uma pasta privada no seu **Google Drive** e mantém **apenas os 3 backups mais recentes**.
5. Envia confirmação (ou alerta de falha) no **Telegram**.

---

## Passo 1 — Configurar o OAuth no Google Cloud Console (uma única vez)

1. Acesse o [Google Cloud Console](https://console.cloud.google.com/) no projeto onde o `GOOGLE_OAUTH_CLIENT_ID` foi criado.
2. Em **APIs e Serviços → Tela de consentimento OAuth**:
   * **Importante:** se o status estiver como **"Em teste" (Testing)**, clique em **"Publicar aplicativo" (Publish App)**. Caso contrário, o Google expira o `refresh_token` a cada **7 dias**.
3. Em **APIs e Serviços → Credenciais → seu ID do cliente OAuth 2.0**:
   * Em **URIs de redirecionamento autorizados**, adicione exatamente:
     `http://127.0.0.1:53682/callback`

---

## Passo 2 — Criar a pasta no Google Drive e gerar o Token

1. No seu Google Drive pessoal, crie uma pasta privada (ex.: `FrangaToys - Backups Supabase`).
2. Copie o **ID da pasta** na URL (`https://drive.google.com/drive/folders/<ID_DA_PASTA>`).
3. No terminal local, dentro de `web/`, gere o `refresh_token` com escopo restrito (`drive.file`):

```powershell
node scripts/backup/get-drive-refresh-token.mjs
```

4. Abra o link exibido no terminal, autorize com a sua conta Google e copie o **`GOOGLE_DRIVE_REFRESH_TOKEN`** impresso no terminal.

---

## Passo 3 — Cadastrar os Secrets no GitHub

No repositório `rcssposito/FrangaToys`, acesse **Settings → Secrets and variables → Actions → New repository secret** e cadastre:

| Secret | Onde pegar |
| :--- | :--- |
| `SUPABASE_DB_URL` | No Supabase Dashboard → **Connect → Session pooler** (porta `5432`, **não** use o host direto `db.*.supabase.co`, pois ele usa apenas IPv6). |
| `BACKUP_ENCRYPTION_KEY` | Crie uma senha longa aleatória (e guarde no seu gerenciador de senhas! Sem ela o backup não abre). |
| `GOOGLE_OAUTH_CLIENT_ID` | Mesmo valor de `web/.env` |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Mesmo valor de `web/.env` |
| `GOOGLE_DRIVE_REFRESH_TOKEN` | Gerado no Passo 2 |
| `GOOGLE_DRIVE_BACKUP_FOLDER_ID` | ID da pasta privada criada no Drive |
| `TELEGRAM_BOT_TOKEN` | *(Opcional)* Mesmo valor de `web/.env` para receber avisos |
| `TELEGRAM_CHAT_ID` | *(Opcional)* Mesmo valor de `web/.env` para receber avisos |

---

## Passo 4 — Testar agora e validar restauração

1. Suba os arquivos para o GitHub (`git push`).
2. No GitHub, abra a aba **Actions → Supabase Biweekly Backup (Google Drive) → Run workflow**.
3. Baixe o arquivo `.sql.gz.enc` gerado na pasta do Google Drive e teste localmente (sem precisar de OpenSSL no Windows):

```powershell
$env:BACKUP_ENCRYPTION_KEY="SUA_SENHA_AQUI"
node scripts/backup/restore-backup.mjs --file "C:\caminho\frangatoys-backup-xxxx.sql.gz.enc" --verify-only
```

Para extrair o `.sql` e restaurar no banco quando precisar:

```powershell
node scripts/backup/restore-backup.mjs --file "C:\caminho\frangatoys-backup-xxxx.sql.gz.enc" --out "restore.sql"
psql "$env:SUPABASE_DB_URL" -f "restore.sql"
```
