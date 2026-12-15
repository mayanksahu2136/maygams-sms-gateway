# API Contract: Maygam SMS Gateway

Base URL is injected at Android build time via `-PMAYGAM_BACKEND_URL` (or `MAYGAM_BACKEND_URL` env / gitignored `local.properties`) and enforced by [`BackendConfig.kt`](app/src/main/java/com/maygam/smsgateway/api/BackendConfig.kt) and [`BackendPolicy.kt`](app/src/main/java/com/maygam/smsgateway/core/BackendPolicy.kt) (e.g. `https://<your-verified-maygam-host>/api/v1`). When omitted, the app enters an explicit **Backend not configured** state and performs no network requests.

The app refuses non-HTTPS URLs, redirects, unapproved hosts, non-443 ports, and embedded credentials. Every request sends `X-Request-Id` and `User-Agent: Maygam-SMS-Gateway/<version>`.

---

## 1. Direct Connect Pairing Sessions (App-Initiated)

1. `POST /sms-gateway/pairing-sessions` (no auth)
   Request: `{ "deviceName": "...", "manufacturer": "...", "model": "...", "androidVersion": "...", "appVersion": "1.1.0" }`
   Response `201`: `{ "sessionId": "pair_...", "pairingCode": "MAYGAM-XXXX", "sessionSecret": "...", "expiresAt": "...", "pollIntervalSeconds": 3 }`
2. Administrator approves session in **Web Admin Console** (`POST /api/v1/admin/sms-gateway/pairing-codes/:id/approve`).
3. `POST /sms-gateway/pairing-sessions/{sessionId}/complete`
   Request: `{ "sessionSecret": "..." }`
   Response `200`: `{ "approved": false, "status": "PENDING_APPROVAL" }` or `{ "approved": true, "status": "APPROVED", "deviceId": "dev_...", "deviceToken": "..." }`
4. Cancel before approval: `POST /sms-gateway/pairing-sessions/{sessionId}/cancel` with `{ "sessionSecret": "..." }`.

## 2. Manual Pairing Code (Admin-Initiated Fallback)

`POST /sms-gateway/devices/pair` (no auth)
Request: `{ "pairingCode": "ABCD-1234", "deviceName": "...", "manufacturer": "...", "model": "...", "androidVersion": "...", "appVersion": "1.1.0" }`
Response `200`: `{ "deviceId": "dev_...", "deviceToken": "<opaque>" }`

## 3. Health & Heartbeat

- `GET /health` (unauthenticated connectivity/health probe)
- `POST /sms-gateway/devices/heartbeat` · `Authorization: Bearer <deviceToken>`
  Request: `{ "appVersion": "1.1.0", "manufacturer": "...", "model": "...", "androidVersion": "...", "simAvailable": true, "selectedSimSlot": 0, "simInfo": [...], "lastError": null }`
  Response `200`: `{ "pendingCount": 0, "serverTime": "..." }`

## 4. Claim Next Job

`GET /sms-gateway/jobs/next` · `Authorization: Bearer <deviceToken>`
Response `200`: `{ "job": { "jobId": "job_...", "to": "+919876543210", "body": "...", "purpose": "OTP", "segmentCount": 1, "expiresAt": "..." } }` or `{ "job": null }`.

Uses atomic `FOR UPDATE SKIP LOCKED` lease (`CLAIMED`, `leaseExpiresAt = now + 90s`).

## 5. Report Result & Delivery Receipts

`POST /sms-gateway/jobs/{jobId}/result` · `Authorization: Bearer <deviceToken>`
Request: `{ "status": "SENDING" | "SENT_TO_MODEM" | "SUBMITTED" | "DELIVERED" | "FAILED" | "UNKNOWN" | "EXPIRED", "reason": "<code>" | null, "simSlotUsed": 0 }`

| Status | Meaning | Sent by Radio? |
|---|---|---|
| `SENDING` | Persisted locally, handing to `SmsManager` | Submitting |
| `SENT_TO_MODEM` / `SUBMITTED` | `SmsManager` SENT broadcast returned `RESULT_OK` for all parts | Yes (carrier accepted) |
| `DELIVERED` | Carrier SMS Delivery Receipt broadcast confirmed `RESULT_OK` | Delivered to handset |
| `FAILED` | Validation, permission, SIM, quota, or carrier error | Failed |
| `UNKNOWN` | Timeout after modem handoff or cancellation during send (never auto-retried) | Possibly |
| `EXPIRED` | Passed `expiresAt` before radio submission | No |

## 6. Public Client REST API (`/api/v1`)

Authenticated via `Authorization: Bearer MAYGAM_API_KEY`:
- `POST /api/v1/sms/send` (`{ to, message, sender?, purpose?, idempotencyKey?, webhookUrl?, ttlSeconds? }`)
- `GET /api/v1/sms/status/:jobId`
- `GET /api/v1/sms/history`
- `GET /api/v1/devices`
- `POST /api/v1/webhooks`
