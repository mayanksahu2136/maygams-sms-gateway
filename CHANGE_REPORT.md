# Change report

## Stage 1.1 — final safety patch (this delivery)

Scope: focused corrections in the existing project. The project was not recreated. Backend repository, Render, Supabase,
environment variables, email OTP, Resend, Google Apps Script and credentials were not touched. Nothing was committed, pushed or deployed.
Backend integration was not started.

### Fix 1 — Atomic daily counter and attempt record

| Before | After |
|---|---|
| Attempt ID and daily counter were written in two separate DataStore edits. A crash between them could record an attempt without its counter. | Both values are read and written in **one** DataStore `edit` transaction (`SettingsRepository.attemptStore`), through `core/AttemptRecorder`. |
| Persistence failure was not handled explicitly. | If the transaction throws, the SMS is **not** sent. The job is reported `FAILED / PERSISTENCE_FAILED`. |
| Expiry was checked before the write only. | Expiry, duplicate-attempt and daily-limit checks are repeated **inside** the transaction, immediately before handoff. |
| Non-atomic `saveAttempted` / `saveDailyCounter` existed. | Removed. No non-atomic write of these values remains (verified by grep). |

Files: `core/AttemptRecorder.kt` (new), `data/GatewaySettings.kt`, `service/GatewayService.kt`.

### Fix 2 — Validate backend job IDs

- Every `jobId` from `GET /jobs/next` is validated with `Ids.isValidJobId` (full-string match of `^[A-Za-z0-9_-]{1,64}$`).
  A malformed ID raises `MalformedResponseException`; the job is not processed.
- `ApiPaths.resultPath` refuses malformed IDs before any path is built.
- `ApiPaths.isSafePath` is checked in every `get()` and `post()` before the request. Only fixed `/sms-gateway/` paths ASCII-only with no `..`
  are accepted.
- The base URL remains fixed (`BackendPolicy.APPROVED_BASE_URL`); redirects remain disabled.
- Malformed job ID tests: `ApiPathsTest` (5 tests, 15 malformed inputs).

Files: `core/ApiPaths.kt` (new), `core/Models.kt` (`Ids.isValidJobId`), `api/GatewayApi.kt`.

### Fix 3 — Unexpected service exceptions

- `CancellationException` is rethrown in every handler (loop, outer guard, send path, finish path).
- New outer guard `guardedLoop()` catches anything escaping the polling coroutine and calls `stopWithError`. The UI moves from CONNECTED
  to ERROR with the exception class name only (no message text, so no OTP or token can appear).
- Inside the loop, unexpected exceptions back off with `LoopPolicy.unexpectedBackoffMs` (bounded at 5 minutes) and are shown in the UI.
  After 10 consecutive unexpected exceptions the gateway stops in ERROR state.
- Any exception during the carrier handoff after the attempt was recorded is reported as `UNKNOWN` (`SEND_INTERNAL_ERROR` or
  `CANCELLED_DURING_SEND`) and is never retried.
- A failed `startForeground` now sets an ERROR state instead of being silent.

Files: `service/GatewayService.kt`, `core/LoopPolicy.kt` (new).

### Fix 4 — Test SMS safety

- Separate state, persisted under its own key (`test_sms_state`). It never touches the customer attempt log or the customer daily counter.
- Cooldown: 60 seconds between test SMS. Daily limit: 5 per day.
- Reservation (cooldown and count) is committed **before** sending. If the reservation cannot be saved, nothing is sent.
- Double taps: the button is disabled while a test is in flight, and the persisted cooldown blocks a second send even across restarts.
- The test body is fixed text with no OTP and no job data. The UI shows only the status and reason code.
- Corrupted test-SMS state resets to empty.

Files: `core/TestSmsPolicy.kt` (new), `data/GatewaySettings.kt` (`tryReserveTestSms`), `ui/GatewayScreen.kt`.

### Fix 5 — Final consistency audit (results)

| Check | Result |
|---|---|
| API_CONTRACT matches GatewayApi | Routes match. The contract was **updated**: added the full transition table, `CLAIMED → UNKNOWN`, the reason-code table with statuses, the local-only validation codes, and the job-ID rule. |
| Every `ReportStatus` has a valid backend transition | Checked. `UNKNOWN` from `CLAIMED` was **missing** from the contract (used by `PREVIOUS_ATTEMPT_RECORDED`). Added to the contract and to `BACKEND_INTEGRATION.md`. |
| Retry handling matches the documented HTTP behaviour | Matches. 401/403 no retry; 409 dropped; 400/422 dropped and counted; 404 queued; 408/429/5xx retried (results 3 times, loop backoff otherwise); `Retry-After` capped at 15 min. |
| Pending reports remain bounded | Yes. `PendingQueue.MAX_ITEMS = 500`, oldest dropped and counted, flush preserves order. |
| SMS expiry checked before carrier handoff | Yes: before the SENDING report, after it, and inside the attempt transaction immediately before `SmsManager`. |
| No job automatically resent after UNKNOWN | Yes. A job already attempted on this device is refused (`PREVIOUS_ATTEMPT_RECORDED`). `UNKNOWN` is never retried by the device. |
| Backend URL fixed and redirects disabled | Yes. Not user-editable. `followRedirects(false)`, `followSslRedirects(false)`. Cleartext disabled. |
| All secrets outside the source ZIP | Yes. Scanned for keystores, `google-services.json`, `local.properties`, `.env`, private keys and key-shaped values: none found. |

Two defects found by the audit and fixed: (1) the `UNKNOWN` transition from `CLAIMED` was undocumented; (2) `AttemptRecorder` returned a
synthetic `FAILED` if its transaction never ran; it now throws, so the caller treats it as "do not send".

### Test-driven fixes made while building this patch

- `kotlinx.coroutines` is not on the kotlinc classpath; the new core test drives the suspend function with the standard library instead.
- The JUnit shim gained message overloads, matching real JUnit.

### Files

- **Added:** `core/ApiPaths.kt`, `core/AttemptRecorder.kt`, `core/TestSmsPolicy.kt`, `core/LoopPolicy.kt`; tests
  `AttemptRecorderTest`, `ApiPathsTest`, `TestSmsPolicyTest`, `LoopPolicyTest`.
- **Replaced:** `api/GatewayApi.kt`, `data/GatewaySettings.kt`, `service/GatewayService.kt`.
- **Patched:** `ui/GatewayScreen.kt` (Test SMS section, imports), `core/Models.kt` (`Ids.isValidJobId`).
- **Updated documents:** `API_CONTRACT.md`, `BACKEND_INTEGRATION.md`, `SECURITY.md`, `TEST_REPORT.md`, `CHANGE_REPORT.md`.

## Stage 1.0.1 — audit fixes (previous delivery)

See the earlier entries in this file's history: fixed backend host, processing order, SMS segment counting, redaction, bounded queue,
Retry-After handling, AGP upgrade and wrapper, the pure `core` package with 62 tests.
