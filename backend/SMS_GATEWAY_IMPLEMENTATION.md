# Maygam SMS Gateway implementation notes

This module implements the independent device and producer APIs matching `android/maygam-sms-gateway/API_CONTRACT.md` and the PostgreSQL Prisma schema/migrations.

## API routes

- `POST /api/v1/sms-gateway/devices/pair` — one-time pairing code exchange.
- `POST /api/v1/sms-gateway/devices/heartbeat` — device status and SIM availability.
- `GET /api/v1/sms-gateway/jobs/next` — atomic queue claim.
- `POST /api/v1/sms-gateway/jobs/:jobId/result` — guarded state transition.
- `POST /api/v1/sms-gateway/devices/revoke` — self-revoke.
- `POST /api/v1/admin/sms-gateway/pairing-codes` — OWNER creates a one-time code (shown once).
- `GET /api/v1/admin/sms-gateway/devices` — OWNER/SUPPORT device list.
- `POST /api/v1/admin/sms-gateway/devices/:id/revoke` — OWNER revokes a device.

## Data protection

- Pairing codes and device tokens are persisted only as SHA-256 hashes.
- Message bodies are encrypted with AES-256-GCM while queued and cleared at terminal states.
- Set `SMS_GATEWAY_ENCRYPTION_KEY` to a base64-encoded random 32-byte key in the backend environment. For local development only, the existing `ENCRYPTION_KEY` is used as a fallback.
- Device bearer tokens are never returned except once during pairing. API logging redacts authorization and cookie headers.
- A carrier `SUBMITTED` result is not a delivery receipt.

## Migration and tests

Review `server/prisma/migrations/20261214190000_sms_gateway/migration.sql` and `server/prisma/migrations/20261215120000_sms_gateway_production/migration.sql` before applying them. Run `npx prisma migrate deploy` only against a local/test database first, then `npm run build` and `npm test`.

## SMS OTP producer integration

The SMS Gateway service stays isolated (`ENABLE_PLATFORM_ROUTES=false`) and exports `enqueueSmsOtp(toNumber, body, expiresAt)` for trusted server-to-server callers or authenticated producer API keys (`POST /api/v1/sms-gateway/jobs`). Legacy email OTP routes remain disabled in standalone mode and do not enqueue SMS jobs. No public endpoint allows unauthenticated callers to queue arbitrary messages.


## Admin monitoring additions
- `GET /api/v1/admin/sms-gateway/jobs?limit=30` returns recent job metadata only; recipient numbers are masked and message bodies are never returned.
- Device list includes `isOnline`, derived from a heartbeat in the previous two minutes; `ACTIVE` means not revoked, not necessarily online.
- Pairing-code characters are selected with `crypto.randomInt` to avoid modulo bias.
- Trusted `enqueueSmsOtp` validates E.164 recipient format, non-empty message, 500-character maximum, and an expiry no more than ten minutes ahead. The caller must still enforce authentication, per-recipient cooldown, attempt limits and abuse controls.
