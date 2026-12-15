# Render Deployment Checklist — Independent Maygam SMS Gateway (FREE Tier Only)

This service is strictly independent from any separate client/website project and is configured in [`render.yaml`](../../render.yaml) for **\$0/month Render Free resources only**. Never add a billing method, paid add-on, or paid upgrade without explicit owner authorization.

---

## 1. Render Free Blueprint Commands & Runtime

- **Node.js Engine**: `>=20.3.0` (configured in [`package.json`](package.json))
- **Root Directory**: `backend/server` ([`render.yaml`](../../render.yaml) sets `rootDir: backend/server`)
- **Web Service Plan**: `free` (**\$0/month** — zero paid web tier)
- **PostgreSQL Plan**: `free` (**\$0/month**, 1 GB cap, 30-day lifecycle — zero paid database tier)
- **Build Command**:
  ```bash
  npm --prefix ../../admin-web ci --include=dev && npm --prefix ../../admin-web run build && npm ci --include=dev && npm run build
  ```
- **Start & Migration Command**:
  ```bash
  npm run start:migrate
  ```
  *(Render Free Web Services do not support `preDeployCommand`, so `npm run start:migrate` runs retry-tolerant `scripts/migrate.mjs` -> `prisma migrate deploy` and then launches `node dist/index.js`, followed immediately by a startup lease/expiry sweep.)*
- **Health Check Path**: `/api/v1/ready` (liveness alternative: `/api/v1/health`)

---

## 2. Important Render Free Tier Limitations & Resilience

1. **15-Minute Sleep & ~60s Cold Start**:
   - Render Free Web Services sleep after 15 minutes of zero inbound traffic and take roughly 45–75 seconds to wake up on the next request.
   - `db.service.ts` and `scripts/migrate.mjs` automatically retry transient PostgreSQL startup connections on wake-up.
   - Android [`GatewayApi.kt`](../../android/maygam-sms-gateway/app/src/main/java/com/maygam/smsgateway/api/GatewayApi.kt) uses a 75s read / 90s call timeout plus jittered exponential backoff and offline `PendingQueue` buffering so cold starts do not cause duplicate SMS sends.
2. **Free PostgreSQL 1 GB Limit & 30-Day Expiration (Critical)**:
   - Render Free PostgreSQL databases cap storage at **1 GB**, include **no automated backups**, and **expire 30 days after creation** (followed by a ~14-day grace window before permanent deletion).
   - **Do NOT store irreplaceable long-term production or customer records in an expiring Free database.** Treat Free Postgres strictly as temporary/testing storage or export before day 30.

### Database Export & Backup Before 30-Day Expiry

Using the **External Database URL** from your Render PostgreSQL dashboard (never commit or print credentials):

```bash
# 1. Export plain SQL or custom-format backup before day 30
pg_dump "<RENDER_EXTERNAL_DATABASE_URL>" --format=custom --no-owner --no-acl -f maygam_backup_$(date +%F).dump

# 2. Restore into a fresh PostgreSQL instance later
pg_restore --no-owner --no-acl -d "<NEW_POSTGRES_DATABASE_URL>" maygam_backup_YYYY-MM-DD.dump
```

---

## 3. Production Environment Variables Checklist

Generate fresh cryptographic secrets locally (`cd backend/server && npm run generate:secrets`) and configure only in Render's Environment tab:

| Variable | Required | Value / Notes |
|---|---|---|
| `NODE_ENV` | Yes | `production` |
| `ENABLE_PLATFORM_ROUTES` | Yes | `false` |
| `DATABASE_URL` | Yes | Wired automatically via Blueprint `fromDatabase` (`maygam-sms-gateway-db`) |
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
