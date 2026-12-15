# Maygam SMS Gateway

Independent SMS Gateway platform consisting of:

1. **Maygam Backend & Public REST API (`backend/server/`)**: Node.js, TypeScript, Express, Prisma ORM, PostgreSQL.
2. **Maygam Web Admin Console (`admin-web/`)**: React + TypeScript integrated SPA served directly by the Maygam backend (11 operational views + Admin Login, White & Blue Theme B).
3. **Maygam Android App (`android/maygam-sms-gateway/`)**: Native Kotlin + Jetpack Compose + Material 3 (`com.maygam.smsgateway`, White & Blue Navigation Drawer Theme B) delivering authorized SMS via physical phone SIM hardware.

**Maygam SMS Gateway** is strictly independent from PDTechno or any external client business. Client websites integrate exclusively via HTTPS REST calls using `Authorization: Bearer MAYGAM_API_KEY` and never connect directly to an Android phone.

---

## Repository Structure

```text
maygams-sms-gateway/
├── admin-web/                  # Integrated React + TypeScript Admin Panel (builds to backend/server/public/admin)
├── android/
│   └── maygam-sms-gateway/     # Native Android app (com.maygam.smsgateway)
├── backend/
│   └── server/                 # Independent Express + Prisma + PostgreSQL SMS Gateway API
├── docs/
│   └── PUBLIC_REST_API.md      # Client integration manual (cURL, JavaScript, PHP & Webhooks)
├── .github/
│   └── workflows/              # Root CI workflow (android-build.yml)
├── render.yaml                 # Render Blueprint (maygam-sms-gateway + maygam-sms-gateway-db)
├── .gitignore                  # Secret, build cache, APK & local-only archive exclusions
├── README.md
└── TEST_REPORT.md
```

---

## Key Capabilities

- **Direct Connect Pairing + Manual Codes**: App-initiated pairing sessions (`POST /api/v1/sms-gateway/pairing-sessions`) approved in Web Admin Console (`POST /api/v1/admin/sms-gateway/pairing-codes/:id/approve`) with QR code display and Android Keystore AES-256-GCM device credential storage.
- **Reliable Queue & Duplicate Prevention**: Atomic PostgreSQL `FOR UPDATE SKIP LOCKED` job leases, deterministic client `Idempotency-Key` support, write-ahead Room + DataStore attempt recording on Android, and `UNKNOWN` timeout states that are never auto-resent.
- **Multi-part SMS & Delivery Receipts**: Carrier GSM-7 / UCS-2 segmentation via `SmsManager.divideMessage` + separate `SENT_TO_MODEM` and `DELIVERED` carrier receipts.
- **Public Client REST API**: `POST /api/v1/sms/send`, `GET /api/v1/sms/status/:jobId`, `GET /api/v1/sms/history`, `GET /api/v1/devices`, `POST /api/v1/webhooks` with scoped `ApiClient` quotas, per-minute rate limits, and HMAC-SHA256 webhook signatures.

See [`docs/PUBLIC_REST_API.md`](docs/PUBLIC_REST_API.md) for cURL, JavaScript, and PHP examples.

---

## Local Setup & Verification

```powershell
# 1. Backend
cd backend/server
npx prisma validate
npx prisma migrate deploy
npm run build
npm test

# 2. Integrated Web Admin Console
cd ../../admin-web
npm test
npm run build

# 3. Android App Unit Tests & Debug APK
cd ../android/maygam-sms-gateway
.\gradlew.bat testDebugUnitTest lintDebug assembleDebug
```

> **Render Free Tier Mode (\$0/month):** [`render.yaml`](render.yaml) is configured exclusively with `plan: free` for both Web Service and PostgreSQL (`startCommand: npm run start:migrate`). See [`backend/server/RENDER_DEPLOYMENT.md`](backend/server/RENDER_DEPLOYMENT.md) for 15-minute sleep / cold-start behavior and 30-day PostgreSQL export commands (`pg_dump`).

> **Production URL Configuration:** Pass `-PMAYGAM_BACKEND_URL=https://<your-verified-maygam-host>/api/v1` (or set `MAYGAM_BACKEND_URL` in environment or gitignored `local.properties`) when building the APK. Unconfigured builds safely display **Backend not configured** and refuse network calls.
