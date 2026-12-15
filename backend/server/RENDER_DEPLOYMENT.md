# Render Deployment Checklist — Independent Maygam SMS Gateway

This service is strictly independent from any separate client/website project (such as PDTechno). Use a **dedicated Render Web Service** and a **dedicated Render PostgreSQL database** (never share another project's database, JWT secret, or encryption key).

## 1. Render Service Commands & Runtime

- **Node.js Engine**: `>=20.3.0` (configured in [`package.json`](package.json))
- **Root Directory**: `backend/server` (or use the repository root [`render.yaml`](../../render.yaml) Blueprint which sets `rootDir: backend/server`)
- **Web Service Plan**: `starter` (or higher paid tier; required by Render for `preDeployCommand`)
- **Build Command**:
  ```bash
  npm --prefix ../../admin-web ci --include=dev && npm --prefix ../../admin-web run build && npm ci --include=dev && npm run build
  ```
  *(Compiles the integrated Web Admin Panel SPA into `backend/server/public/admin` and builds the TypeScript + Prisma backend cleanly.)*
- **Pre-Deploy Command**:
  ```bash
  npx prisma migrate deploy
  ```
- **Start Command**:
  ```bash
  npm start
  ```
- **Health Check Path**:
  ```text
  /api/v1/ready
  ```
  (Liveness-only alternative: `/api/v1/health`)

## 2. Production Environment Variables Checklist

Generate fresh cryptographic secrets locally (`cd backend/server && npm run generate:secrets`) and paste them only into Render's Environment tab:

| Variable | Required | Value / Notes |
|---|---|---|
| `NODE_ENV` | Yes | `production` |
| `ENABLE_PLATFORM_ROUTES` | Yes | `false` |
| `DATABASE_URL` | Yes | Dedicated Render PostgreSQL internal connection string via Blueprint `fromDatabase` |
| `SMS_GATEWAY_ENCRYPTION_KEY` | Yes | Fresh 32-byte base64 AES-256-GCM key |
| `JWT_SECRET` | Yes | Fresh 64-char hex / >= 32-char secret for admin JWT signing |
| `SMS_GATEWAY_WEBHOOK_SECRET` | Recommended | Fresh 64-char hex secret (>= 16 chars) for HMAC-SHA256 webhook signatures |
| `ADMIN_EMAIL` | Recommended | Initial owner email (empty falls back to `admin@sms-gateway.local`) |
| `ADMIN_INITIAL_PASSWORD` | Initial setup | Strong initial owner password (>= 8 chars); change immediately after login |
| `TRUST_PROXY` | Yes | `1` |
| `ALLOW_MEMORY_DB` | Yes | `false` |
| `ALLOW_BEARER_AUTH` | Recommended | `true` |
| `CORS_ALLOWED_ORIGINS` | Optional | Extra comma-separated browser origins (same-origin Admin Panel works without extra config) |
| `SMS_GATEWAY_SWEEP_INTERVAL_MS` | Optional | `30000` |
| `SMS_GATEWAY_LEASE_SECONDS` | Optional | `90` |
| `SMS_GATEWAY_DEFAULT_TTL_SECONDS` | Optional | `300` |
| `SMS_GATEWAY_MAX_TTL_SECONDS` | Optional | `3600` |

## 3. PostgreSQL & Blueprint Configuration

- [`render.yaml`](../../render.yaml) provisions an independent Render PostgreSQL database (`maygam-sms-gateway-db`, plan `basic-256mb`, `databaseName: maygam_sms_gateway`, `user: sms_gateway_user`).
- Persistent models (`admin_users`, `api_clients`, `sms_gateway_devices`, `sms_gateway_pairing_codes`, `sms_gateway_api_keys`, `sms_gateway_jobs`, `sms_gateway_job_events`, `webhooks`, `webhook_deliveries`, `usage_records`, `audit_logs`) reside in PostgreSQL.

## 4. Verification After Deploy

1. Open `https://<your-render-service>/api/v1/ready` and verify `200` with `database: "ok"` and `encryption: "ok"`.
2. Open `https://<your-render-service>/` in a browser to access the integrated **Maygam Admin Console**, sign in with `ADMIN_EMAIL` / `ADMIN_INITIAL_PASSWORD`, and update the password under **Admin Profile**.
3. Build the Android APK configured with `-PMAYGAM_BACKEND_URL=https://<your-verified-render-host>/api/v1` (`BackendConfig` / `BackendPolicy`), install it on an authorized Android phone, and approve its Direct Connect request inside **Admin Console -> Android Devices**.
