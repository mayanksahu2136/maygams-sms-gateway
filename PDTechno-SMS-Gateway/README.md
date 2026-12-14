# PDTechno SMS Gateway (private Android app)

Turns **your own phone and SIM** into the SMS sender for the PDTechno backend. The backend creates OTP and SMS jobs;
this app claims authorized jobs over HTTPS and sends them through the SIM.

- Package: `com.pdtechno.smsgateway` · Version 1.0.1 (versionCode 2)
- Private APK only. Not for the Play Store.
- minSdk 26 (Android 8.0) · compileSdk 35 · targetSdk 35 · AGP 8.7.3 · Kotlin 2.0.21 · Gradle 8.9
- One universal APK (no native code).

## Honest status

Latest audit: FINAL_AUDIT_REPORT.md. Build status: **BLOCKED in the sandbox** (no Gradle/Android SDK access). Installation: APK_INSTALLATION_GUIDE.md.


| Item | Status |
|---|---|
| Pure safety logic (`core` package) | Compiled with Kotlin 2.0.21 and **84 unit tests run and passed** (see TEST_REPORT.md; Gradle unit tests not yet run) |
| Android app (service, UI, SMS, Keystore, HTTP) | Written, **not compiled**: no Android SDK in the build sandbox |
| Gradle wrapper | Present (wrapper jar and script from Gradle v8.9.0 source). Not executed: distribution download blocked here |
| APK | **Not built.** Build it yourself (APK_BUILD_GUIDE.md) |
| Backend gateway routes | **Not implemented.** Proposed in API_CONTRACT.md and BACKEND_INTEGRATION.md |

## Project layout

```
app/src/main/java/com/pdtechno/smsgateway/
  core/         Pure Kotlin, no Android imports, fully unit-tested:
                SendPolicy (send decision order), SmsSegments (GSM-7/UCS-2 segments), SmsValidation,
                BackendPolicy (approved host only), PendingQueue (bounded, corruption-tolerant),
                AttemptLog (never re-send), DailyCounter, Backoff, Errors/HttpRetryPolicy, Redact, Models
  api/          GatewayApi: HTTPS client, fixed host, no redirects, bounded retries for result reports
  data/         CredentialStore (Keystore-encrypted token), SettingsRepository (DataStore)
  sms/          SimInfo (SIM list, default-SMS hint), SmsSender (SmsManager + send callback)
  service/      GatewayService (foreground service loop), GatewayState (in-memory UI state)
  ui/           MainActivity, Compose screen, theme
app/src/test/   Unit tests for core/
docs/           FCM_WAKEUP_EVALUATION.md
```

## How a job is handled (in order)

1. Backend leases a job to this device (`GET /sms-gateway/jobs/next`).
2. `SendPolicy` checks, in order: expiry → previously attempted on this device → recipient and single-segment message →
   SMS permission → SIM selection → daily limit. The first failure is reported and nothing is sent.
3. Report `SENDING` to the backend. If that report fails, nothing was sent.
4. Re-check expiry (it can pass during the network call).
5. Record the attempt locally **before** `SmsManager` is called (write-ahead).
6. Hand the SMS to the carrier and wait for the callback. Report `SUBMITTED`, `FAILED`, or `UNKNOWN` (no callback in 60 s).
7. If the report cannot be sent, it is queued locally (bounded to 500) and flushed on the next heartbeat.

An `UNKNOWN` send is **never** retried by the device. A job the device has already attempted is never sent again, even if
the backend re-leases it.

## Important limits

- **SUBMITTED means the carrier accepted the SMS.** It does not mean the recipient received it.
- Nothing is sent while the phone is offline, has no SIM, or the app process is stopped.
- **Not 24/7.** A foreground service on Android 15 has a 6-hour-per-24-hour budget, and battery optimization can pause the app.
  See docs/FCM_WAKEUP_EVALUATION.md. Exempt the app from battery optimization in phone settings.
- After a reboot or a process kill the gateway stays stopped until you tap START.
- SMS history is in memory only and clears when the app closes.
- Dual SIM: the gateway refuses to send until you choose a SIM. It never guesses.

See CHANGE_REPORT.md for what changed in this stage, TEST_REPORT.md for what was executed, SECURITY.md for the threat model.
