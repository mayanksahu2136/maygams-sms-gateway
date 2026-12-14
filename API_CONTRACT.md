# API contract: SMS gateway (PROPOSED)

Base URL, fixed in the app: `https://pdtechno-backend.onrender.com/api/v1`.
The app will send a bearer token **only** to this host. Redirects are not followed.

**Status: proposed. None of these routes exist in the PDTechno backend yet.** Treat every route below as a design to be
implemented and reviewed, not as a verified contract.

Every request carries `X-Request-Id` (UUID) and `User-Agent: PDTechno-SMS-Gateway/<version>`.

## 1. Pair a device

`POST /sms-gateway/devices/pair` (no auth)

Request: `{ "pairingCode": "ABCD-1234", "deviceName": "Pixel 7", "appVersion": "1.0.1" }`

Response `200`: `{ "deviceId": "dev_…", "deviceToken": "<opaque, at least 256 bits>" }`

Rules: codes are one-time, expire after 10 minutes, stored hashed, and rate-limited per IP.
Errors: `400` invalid body · `401` wrong, used or expired code · `429` too many attempts.

## 2. Heartbeat

`POST /sms-gateway/devices/heartbeat` · `Authorization: Bearer <deviceToken>`

Request: `{ "appVersion": "1.0.1", "simAvailable": true }`
Response `200`: `{ "pendingCount": 2, "serverTime": "2026-12-14T10:00:00Z" }`

Sent before every poll. `simAvailable: false` tells the backend this phone will not claim jobs (no SIM).

## 3. Claim next job

`GET /sms-gateway/jobs/next` · `Authorization: Bearer <deviceToken>`

Response `200` with a job:
```json
{ "job": { "jobId": "job_…", "to": "+919876543210", "body": "Your PDTechno verification code is 123456. It is valid for 5 minutes. Do not share this code with anyone.", "purpose": "OTP", "expiresAt": "2026-12-14T10:05:00Z" } }
```
Response `200` with nothing pending: `{ "job": null }`

The backend leases the job to this device in one transaction: state `CLAIMED`, `leaseExpiresAt = now + 90 s`.
No other device can claim it. The backend must not return jobs whose `expiresAt` has passed.

## 4. Report a result

`POST /sms-gateway/jobs/{jobId}/result` · `Authorization: Bearer <deviceToken>`

Request: `{ "status": "SENDING" | "SUBMITTED" | "FAILED" | "UNKNOWN" | "EXPIRED", "reason": "<code>" | null }`
Response `200`: `{ "ok": true }`

Allowed transitions (anything else → `409`):

| from | to | when the app sends it |
|---|---|---|
| `CLAIMED` | `SENDING` | normal path, before SmsManager is called |
| `CLAIMED` | `EXPIRED` | job already past `expiresAt` at pick-up |
| `CLAIMED` | `FAILED` | pre-send rejection (recipient, permission, SIM, daily limit) |
| `CLAIMED` | `UNKNOWN` | `PREVIOUS_ATTEMPT_RECORDED`: this device already attempted the job |
| `SENDING` | `SUBMITTED` | carrier accepted the SMS |
| `SENDING` | `FAILED` | carrier error, `EXPIRED_BEFORE_SEND`, `DAILY_LIMIT`, `PERSISTENCE_FAILED`, `SEND_PERMISSION_DENIED` |
| `SENDING` | `UNKNOWN` | no callback within 60 s, cancellation or internal error after the attempt was recorded |
| same status | same status | accepted again as a no-op (idempotent) |

Every `ReportStatus` has at least one transition above: `SENDING` from `CLAIMED`; `SUBMITTED`, `FAILED`, `UNKNOWN` from `SENDING`
(and `FAILED`, `UNKNOWN` also from `CLAIMED`); `EXPIRED` from `CLAIMED`.

Status meanings:

| status | meaning | handed to carrier? |
|---|---|---|
| `SENDING` | the phone is about to hand the SMS to the carrier (reported before SmsManager is called) | not yet |
| `SUBMITTED` | the carrier accepted the SMS. **Not a delivery receipt** | yes |
| `FAILED` | rejected before sending, or the carrier reported an error | no |
| `UNKNOWN` | no send callback within 60 s, or the process was stopped mid-send | possibly |
| `EXPIRED` | the job was past `expiresAt` when the phone picked it up | no |

Reason codes the app can send (all are sent in the `reason` field; `null` when not applicable):

| code | status | meaning |
|---|---|---|
| `JOB_EXPIRED` | `EXPIRED` | expired before the phone picked it up |
| `EXPIRED_BEFORE_SEND` | `FAILED` | expired during the SENDING report or inside the attempt transaction |
| `INVALID_RECIPIENT` | `FAILED` | not E.164 |
| `EMPTY_BODY` | `FAILED` | blank message |
| `BODY_NOT_SINGLE_SEGMENT` | `FAILED` | message would need more than one SMS segment |
| `SEND_PERMISSION_DENIED` | `FAILED` | SEND_SMS not granted |
| `SIM_UNAVAILABLE` | `FAILED` | no active SIM |
| `SIM_NOT_SELECTED` | `FAILED` | dual SIM without an explicit choice |
| `DAILY_LIMIT` | `FAILED` | device daily safety limit reached |
| `PERSISTENCE_FAILED` | `FAILED` | the local attempt record could not be saved, so the SMS was NOT sent |
| `PREVIOUS_ATTEMPT_RECORDED` | `UNKNOWN` | this device already attempted the job; never sent again |
| `SMS_ERROR` | `FAILED` | carrier reported an error code |
| `SMS_REJECTED` | `FAILED` | SmsManager rejected the call before handing over |
| `SEND_RESULT_TIMEOUT` | `UNKNOWN` | no callback within 60 s |
| `CANCELLED_DURING_SEND` | `UNKNOWN` | the gateway was stopped while waiting for the carrier callback |
| `SEND_INTERNAL_ERROR` | `UNKNOWN` | an unexpected exception after the attempt was recorded |

Local-only validation codes (`NOT_HTTPS`, `HOST_NOT_APPROVED`, `PORT_NOT_APPROVED`, `PATH_NOT_APPROVED`, `QUERY_NOT_ALLOWED`,
`CREDENTIALS_IN_URL`, `INVALID_URL`) are used only inside the app to refuse a bad backend URL. They are never sent to the backend.

Job IDs: every `jobId` received from `GET /jobs/next` is validated against `^[A-Za-z0-9_-]{1,64}$` (full-string match). A malformed
ID is rejected before any path is built, and the app does not act on that job. The backend should never issue such IDs.

**Backend rules:**
- A job in `SENDING` or `UNKNOWN` is **never** returned to `PENDING` or re-leased for sending. An expired lease in `SENDING` becomes `UNKNOWN`.
- Only a new OTP request from a user creates a new job. Never clone a job to retry it.
- Results for jobs claimed by another device → `403`.

## 5. Revoke a device

`POST /sms-gateway/devices/revoke` · `Authorization: Bearer <deviceToken>`
Response `200`: `{ "ok": true }`. The token stops working immediately. Jobs currently `CLAIMED` for this device return to
`PENDING` only if they were never reported as `SENDING`. Jobs in `SENDING` become `UNKNOWN`.

## Errors

Body: `{ "error": { "code": "<CODE>", "message": "<safe text, no secrets, no OTP>" } }`

| HTTP | app behaviour |
|---|---|
| `401` / `403` | token rejected → gateway stops, local credential is deleted, user must pair again |
| `409` | the job's state does not allow the transition → app drops the report (no retry) and polls again |
| `400` / `422` | the report is invalid and will never succeed → app drops it (counted as dropped) |
| `404` | route missing (for example during a deploy) → app keeps the report queued and retries later |
| `408` / `429` / `5xx` | transient → result reports retry up to 3 times; the polling loop backs off; `Retry-After` honoured, capped at 15 minutes |
| network failure | app retries with exponential backoff (5 s doubling, 5 min cap) |

Response bodies are never logged by the app; they may contain OTP text.

## Consistency audit (Stage 1.1)

Checked mechanically against the source: every route in `GatewayApi` appears here; every reason code the app can send appears in
the table above; every `ReportStatus` has a valid transition from the state the app is in when it reports it. A transition that is
not in the table is a bug on one side and must be fixed before release.
