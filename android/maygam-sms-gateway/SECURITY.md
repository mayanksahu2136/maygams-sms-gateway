# Security notes (Stage 1)

## Threat model

Private app, one phone. Main risks:
1. Someone uses the device token to send SMS through your SIM (fraud, cost, carrier suspension).
2. The token is sent to a host other than the approved Maygam SMS Gateway backend (for example via a redirect or a typed URL).
3. A forged or replayed backend job makes the phone message an arbitrary number.
4. An OTP leaks through logs, history, backups, screenshots or crash reports.
5. The phone is lost while paired.
6. A job is sent twice (for example after an uncertain result or a re-lease).

## Controls

| Risk | Control | Where |
|---|---|---|
| Token to wrong host | Base URL injected at build time via `MAYGAM_BACKEND_URL` and enforced by `core/BackendPolicy` + `api/BackendConfig` (HTTPS, port 443, path `/api/v1`, no user info, no query; blank enters **Backend not configured**). Not user-editable in UI. | `core/BackendPolicy`, `api/BackendConfig`, `api/GatewayApi` |
| Token via redirect | `followRedirects(false)`, `followSslRedirects(false)` | `api/GatewayApi` |
| Cleartext traffic | `usesCleartextTraffic=false` | manifest |
| Token theft from disk | AES-256-GCM key in Android Keystore; ciphertext in SharedPreferences; `allowBackup=false` | `data/CredentialStore` |
| Token in logs/UI | `DeviceCredentials.toString()` redacted; no logging calls in app code | `core/Models` |
| Wrong recipient or content | E.164 validation; single-segment rule with real GSM-7/UCS-2 counting; backend chooses recipient | `core/SmsValidation`, `core/SmsSegments` |
| Sending without permission | `SEND_SMS` checked per job, before SIM check | `core/SendPolicy` |
| Sending through the wrong SIM | Dual SIM requires explicit selection; stale selection refused on dual SIM | `core/SendPolicy` |
| Stale OTP | Expiry checked before the job, again after the SENDING report, and before SmsManager | `service/GatewayService` |
| Double send | Attempt recorded locally BEFORE SmsManager; re-leased jobs with a recorded attempt are refused as UNKNOWN | `core/AttemptLog`, `core/SendPolicy` |
| Uncertain send resent | UNKNOWN is reported and never retried by the device; cancellation mid-send becomes UNKNOWN | `service/GatewayService` |
| Runaway sending | Daily limit (1 to 500, default 50), counted at handover to the carrier | `core/DailyCounter` |
| Emergency | Emergency stop cancels the loop; no new claims until START | `service/GatewayService` |
| Queue abuse / corruption | Pending queue bounded at 500 (oldest dropped, counted); corrupted entries dropped individually | `core/PendingQueue` |
| Unbounded responses | Response body read capped at 64 KB | `api/GatewayApi` |
| Retry storms | Exponential backoff, `Retry-After` honoured and capped at 15 min; non-transient 4xx not retried | `core/Backoff`, `core/Errors` |
| Attempt record and counter drifting apart | Attempt ID and daily counter written in ONE DataStore edit; if the edit throws, the SMS is not sent (`PERSISTENCE_FAILED`) | `core/AttemptRecorder`, `data/SettingsRepository.attemptStore` |
| Expired OTP sent | Expiry checked before the SENDING report, after it, and inside the attempt transaction (immediately before handoff) | `core/SendPolicy`, `core/AttemptRecorder`, `service/GatewayService` |
| Malicious job ID in paths | Job IDs validated with full-string regex; `ApiPaths` builds only fixed `/sms-gateway/` paths and checks them before each request | `core/Models` (`Ids`), `core/ApiPaths`, `api/GatewayApi` |
| Unexpected crash leaves UI CONNECTED | Outer guard around the polling coroutine; any unexpected exception sets ERROR with the exception class name only; stops after 10 consecutive | `service/GatewayService`, `core/LoopPolicy` |
| Cancellation swallowed | `CancellationException` is rethrown in every handler | `service/GatewayService` |
| Test SMS flooding or OTP-like confusion | Separate state: 60 s cooldown, 5 per day, reservation persisted before sending, in-flight button lock; test body contains no OTP | `core/TestSmsPolicy`, `data/SettingsRepository.tryReserveTestSms`, `ui/GatewayScreen` |

## Known limitations

- **Bearer token, not request signing.** Requests rely on TLS for integrity. Adding an HMAC over timestamp and body would
  protect against replay even if TLS were terminated elsewhere. Recommended for Stage 2; not implemented.
- **Token in memory while the gateway runs.** It is decrypted into process memory for the duration of the loop.
- **Rooted phones or malware with root** can read app memory. Keystore protection depends on the device's hardware.
- **No pinned certificates.** The app trusts the system CA store for the configured `MAYGAM_BACKEND_URL` host validated by `BackendPolicy.kt`.
- **No delivery guarantee.** `SUBMITTED` is not delivery.
- **Carrier policy.** Large volumes from a personal SIM may breach terms and get the SIM suspended.
- **History and queue are not encrypted at rest** (DataStore, in-memory history). The queue holds job IDs, statuses and
  reasons only: no numbers and no OTP text. The attempt log holds job IDs only.
- **Pairing code entry** is typed by you; there is no clipboard protection.
- **Crash between recording and carrier handoff** is treated as "attempted". The SMS is then never sent by this device, and
  the job is reported UNKNOWN. This is deliberate: a missed OTP is preferable to a duplicate one.

## Operational advice

- Set a screen lock on the phone.
- Unpair from the admin panel and from the app when the phone is lost or sold.
- Check the admin SMS job log regularly for unexpected recipients.
- Install this APK only on your own phone.
