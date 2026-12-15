# Backend design reference — Maygam SMS Gateway

*Note: This Stage 1 proposal has been superseded by the implemented independent backend in `backend/server/` (`src/modules/sms-gateway/`).*

**Nothing has been changed in your backend repository, on Render, in Supabase, in environment variables, or in
email OTP / Resend / Google Apps Script.** This is a design to review. Apply it on a feature branch, test locally,
and migrate only after you approve the schema.

## Must not change

- Email OTP (Google Apps Script and Resend) and its routes and behaviour.
- Existing auth routes.
- The app never generates customer OTPs. The backend does.

## Where the code goes

A new module `server/src/modules/sms-gateway/` with routes under `/api/v1/sms-gateway/` (see API_CONTRACT.md),
plus one small hook in the existing **SMS** OTP path that creates a job. Email OTP does not call this module.

## Data model (Prisma, proposal — not applied)

```prisma
model SmsGatewayDevice {
  id          String    @id @default(cuid())
  name        String
  tokenHash   String    @unique             // SHA-256 of the device token; never the raw token
  status      String    @default("ACTIVE")  // ACTIVE | REVOKED
  appVersion  String?
  simAvailable Boolean  @default(false)
  lastSeenAt  DateTime?
  createdAt   DateTime  @default(now())
  revokedAt   DateTime?
  jobs        SmsJob[]
}

model SmsGatewayPairingCode {
  id         String    @id @default(cuid())
  codeHash   String    @unique             // SHA-256 of the one-time code
  expiresAt  DateTime
  usedAt     DateTime?
  createdAt  DateTime  @default(now())
}

model SmsJob {
  id             String    @id @default(cuid())
  purpose        String    @default("OTP")
  toNumber       String                    // E.164
  bodyEncrypted  String                    // OTP text, encrypted at rest; cleared on any terminal state
  status         String    @default("PENDING") // PENDING | CLAIMED | SENDING | SUBMITTED | FAILED | UNKNOWN | EXPIRED
  reason         String?
  deviceId       String?
  device         SmsGatewayDevice? @relation(fields: [deviceId], references: [id])
  leaseExpiresAt DateTime?
  expiresAt      DateTime
  attempts       Int       @default(0)
  createdAt      DateTime  @default(now())
  updatedAt      DateTime  @updatedAt

  @@index([status, expiresAt])
}
```

Notes:
- Store the OTP only in `bodyEncrypted`. Clear it when the job reaches `SUBMITTED`, `FAILED`, `UNKNOWN` or `EXPIRED`.
- Enforce the existing OTP cooldown and attempt limits **before** creating the job.

## Claiming jobs (single winner)

One transaction with `FOR UPDATE SKIP LOCKED`:

```sql
UPDATE "SmsJob"
SET status = 'CLAIMED', "deviceId" = $1,
    "leaseExpiresAt" = now() + interval '90 seconds', attempts = attempts + 1
WHERE id = (
  SELECT id FROM "SmsJob"
  WHERE status = 'PENDING' AND "expiresAt" > now()
  ORDER BY "createdAt"
  LIMIT 1
  FOR UPDATE SKIP LOCKED
)
RETURNING id, "toNumber", "bodyEncrypted", "expiresAt";
```

Use `prisma.$queryRaw` inside `prisma.$transaction`.

## State transitions (enforce on every result route; anything else → 409)

- `CLAIMED → SENDING | EXPIRED | FAILED | UNKNOWN` (`UNKNOWN` is sent when the device already attempted the job)
- `SENDING → SUBMITTED | FAILED | UNKNOWN`
- Repeating the same status is a no-op.
- Reject results from any device other than `job.deviceId` with `403`.

## Lease recovery (background job, every minute)

- `CLAIMED` and lease expired → back to `PENDING` (the phone never reported SENDING, so it cannot have sent).
- `SENDING` and lease expired → `UNKNOWN`. **Never** back to `PENDING`.
- `PENDING` and `expiresAt` passed → `EXPIRED`; clear the body.

## Routes

Implement the routes in API_CONTRACT.md. Every route must:
1. Hash the bearer token and load an `ACTIVE` device. Otherwise `401`.
2. Refuse to hand out jobs when `simAvailable` is false (the device said it cannot send).
3. Enforce the transition table above.
4. Rate-limit pairing and heartbeat.
5. Never log bodies, tokens or OTPs.

## Pairing

Admin creates an 8-character one-time code shown once, expiring in 10 minutes. Store only its hash. On use: check the hash,
not expired, not used; create the device; mark the code used; return the raw device token once.

## Environment (Render) — to add by you, not by this proposal

- `SMS_GATEWAY_ENCRYPTION_KEY`: 32-byte key, base64 encoded. Set in Render only.
- No third-party SMS provider is needed; the phone is the sender.

## Manual steps for you

1. Review and approve the schema. Create and review the migration yourself. Nothing has been applied to Supabase.
2. Implement on a feature branch; run tests against a local Postgres.
3. Deploy to Render only after the tests pass.
4. Create a pairing code from the admin panel and pair the phone.

## Backend test cases

- Two concurrent claims return different jobs, or one returns null.
- A revoked device gets `401` on every route.
- A `SENDING` job with an expired lease becomes `UNKNOWN` and is not re-queued.
- A result for a job claimed by another device gets `403`.
- An illegal transition (for example `SUBMITTED → SENDING`) gets `409`.
- A pairing code works once.
- A device with `simAvailable: false` receives no job.
- Existing email OTP tests still pass unchanged.
