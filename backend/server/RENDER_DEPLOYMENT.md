# Render Deployment Checklist — Independent Maygam SMS Gateway (FREE Tier + Neon Postgres)

This service is strictly independent from any separate client/website project and is configured in [`render.yaml`](../../render.yaml) for **\$0/month Render Free Web Service** connected to your independent **Neon Lakebase PostgreSQL** project (`\$0/month` Free tier). Never add a billing method, paid add-on, or paid upgrade without explicit owner authorization.

---

## 1. Render Free Blueprint Commands & Runtime

- **Node.js Engine**: `>=20.3.0` (configured in [`package.json`](package.json))
- **Root Directory**: `backend/server` ([`render.yaml`](../../render.yaml) sets `rootDir: backend/server`)
- **Web Service Plan**: `free` (**\$0/month** — zero paid web tier)
- **PostgreSQL Database**: External **Neon PostgreSQL** (`\$0/month` Free tier; no Render-managed expiring DB provisioned in `render.yaml`)
- **Build Command**:
  ```bash
  npm --prefix ../../admin-web ci --include=dev && npm --prefix ../../admin-web run build && npm ci --include=dev && npm run build
  ```
- **Start & Migration Command**:
  ```bash
  npm run start:migrate
  ```
  *(Render Free Web Services do not support `preDeployCommand`, so `npm run start:migrate` runs retry-tolerant `scripts/migrate.mjs` -> `prisma migrate deploy` using `DATABASE_URL_UNPOOLED` and then launches `node dist/index.js` using pooled `DATABASE_URL`, followed immediately by a startup lease/expiry sweep.)*
- **Health Check Path**: `/api/v1/ready` (liveness alternative: `/api/v1/health`)

---

## 2. Neon PostgreSQL & Free Tier Resilience

1. **Pooled vs. Direct Connections (`prisma/schema.prisma`)**:
   - `DATABASE_URL`: Neon **pooled** (`-pooler`) PostgreSQL connection string (`?sslmode=require&channel_binding=require`) used by Prisma Client at application runtime.
   - `DATABASE_URL_UNPOOLED`: Neon **direct (unpooled)** PostgreSQL connection string (`?sslmode=require&channel_binding=require`) configured via `directUrl` for `prisma migrate deploy`.
2. **Cold-Start Wakeup (Render Free + Neon Scale-to-Zero)**:
   - Render Free Web Services sleep after 15 minutes without inbound traffic (~45–75s wake-up), and Neon Free computes scale to zero after inactivity (~0.5–2s wake-up).
   - `db.service.ts` and `scripts/migrate.mjs` automatically retry transient PostgreSQL startup connections with backoff.
   - Android [`GatewayApi.kt`](../../android/maygam-sms-gateway/app/src/main/java/com/maygam/smsgateway/api/GatewayApi.kt) uses a 75s read / 90s call timeout plus jittered exponential backoff and offline `PendingQueue` buffering so cold starts do not cause duplicate SMS sends.
3. **Database Backups & Branch Safety**:
   - Always take a `pg_dump` or Neon snapshot/branch before major schema changes. Never point test runs at your `production` Neon branch.

```bash
# Export custom-format backup from Neon direct URL (never commit or print credentials)
pg_dump "<NEON_DATABASE_URL_UNPOOLED>" --format=custom --no-owner --no-acl -f maygam_backup_$(date +%F).dump
```

---

## 3. Production Environment Variables Checklist (Render Dashboard)

Generate fresh cryptographic secrets locally (`cd backend/server && npm run generate:secrets`) and configure these variables in Render's **Environment** tab before deploying:

| Variable | Required | Value / Notes |
|---|---|---|
| `NODE_ENV` | Yes | `production` |
| `ENABLE_PLATFORM_ROUTES` | Yes | `false` |
| `DATABASE_URL` | Yes | Neon **pooled** connection URI (`-pooler` host, `?sslmode=require&channel_binding=require`) |
| `DATABASE_URL_UNPOOLED` | Yes | Neon **direct** (unpooled) connection URI for `prisma migrate deploy` |
| `SMS_GATEWAY_ENCRYPTION_KEY` | Yes | Fresh 32-byte base64 AES-256-GCM key |
| `JWT_SECRET` | Yes | Fresh 64-char hex / >= 32-char secret for admin JWT signing |
| `SMS_GATEWAY_WEBHOOK_SECRET` | Recommended | Fresh 64-char hex secret (>= 16 chars) for HMAC-SHA256 webhook signatures |
| `ADMIN_EMAIL` | Recommended | Initial owner email (empty falls back to `admin@sms-gateway.local`) |
| `ADMIN_INITIAL_PASSWORD` | Initial setup | Strong initial owner password (>= 8 chars); change immediately after login |
| `TRUST_PROXY` | Yes | `1` |
| `ALLOW_MEMORY_DB` | Yes | `false` |
| `ALLOW_BEARER_AUTH` | Recommended | `true` |
| `CORS_ALLOWED_ORIGINS` | Optional | Extra comma-separated browser origins (same-origin Admin Panel needs none) |
| `SMS_GATEWAY_SWEEP_INTERVAL_MS` | Optional | `30000` |
| `SMS_GATEWAY_LEASE_SECONDS` | Optional | `90` |
| `SMS_GATEWAY_DEFAULT_TTL_SECONDS` | Optional | `300` |
| `SMS_GATEWAY_MAX_TTL_SECONDS` | Optional | `3600` |

---

## 4. Verification After Deploy

1. Open `https://<your-render-service>/api/v1/ready` (allow up to 60s if waking from sleep) and confirm `200` with `database: "ok"` and `encryption: "ok"`.
2. Open `https://<your-render-service>/` to sign in to the integrated **Maygam Admin Console** and update the initial password in **Admin Profile**.
3. Build the Android APK with `-PMAYGAM_BACKEND_URL=https://<your-verified-render-host>/api/v1` and pair via **Direct Connect**.
