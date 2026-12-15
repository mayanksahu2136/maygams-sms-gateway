# Final audit report — Maygam SMS Gateway 1.0.1 (Stage 1 archive)

Method: file inventory, static inspection, scripted consistency checks, and an attempt to run Gradle and build the APK.
Severity: Critical (blocks use) · High (requirement unmet, real risk) · Medium · Low.

## A. Build and environment

| # | Finding | Severity | Status |
|---|---|---|---|
| A1 | Gradle distribution, Google Maven, Maven Central, Android SDK unreachable from the build sandbox (re-checked this session: all `000`) | Critical | **Open — environment blocker.** No Gradle build, no Android compile, no lint, no APK. |
| A2 | Android code has never been compiled. Compile risks are listed in FINAL_TEST_REPORT.md | Critical | Open until a real build runs |
| A3 | Gradle wrapper jar and script come from the Gradle v8.9.0 source on GitHub; the distribution checksum is not pinned | Low | Open. Verify with `gradlew --version` on your machine |
| A4 | AGP 8.7.3, Kotlin 2.0.21, Compose compiler plugin 2.0.21, Compose BOM 2024.09.00, Gradle 8.9, compileSdk/targetSdk 35, minSdk 26, JVM 17. Believed compatible, not verified | High | Open until built |
| A5 | No launcher icon declared: the app had no `android:icon` | Medium | **Fixed.** Vector icon `res/drawable/ic_launcher.xml` added and referenced in the manifest. XML well-formedness checked; the icon has not been rendered by a build |

## B. Requirements not implemented

| # | Requirement | Finding | Severity | Status |
|---|---|---|---|---|
| B1 | Recovery after phone restart | No BOOT_COMPLETED receiver. `START_NOT_STICKY` means the gateway stays stopped after a reboot until the user taps START | High | Open. Deliberate for Android 15 background-start limits; must be documented to the user, not claimed |
| B2 | WorkManager for recovery and deferrable tasks | No WorkManager dependency or worker | Medium | Open. Not needed for correctness today; not added |
| B3 | Dashboard shows daily SMS usage | The screen shows the daily limit setting and sent/failed totals, not today's usage count | Medium | Open. Daily usage is stored in `DailyCounter` and could be displayed |
| B4 | Privacy and security information view | No such screen | Low | Open. SECURITY.md exists but is not shown in the app |
| B5 | Explicit user confirmation before test SMS | The button sends after one tap; no confirmation dialog | Medium | Open |
| B6 | Delivery status (SMS delivered callback) | Only the sent callback is used. Status stops at SUBMITTED / FAILED / UNKNOWN, which is correct; delivered is never claimed | Low | By design. Delivery receipts are not implemented |
| B7 | Multipart SMS | Multi-segment messages are refused (`BODY_NOT_SINGLE_SEGMENT`). The request asked for multipart handling | Medium | By design for OTP safety. Multipart is not implemented |
| B8 | Backend routes | The five routes are proposed; none exist. Pairing and job claiming cannot succeed end to end | High | Open. Backend work is out of scope for this task |

## C. Safety and security (verified by reading the code)

| # | Area | Result |
|---|---|---|
| C1 | HTTPS only, cleartext disabled | Verified (`usesCleartextTraffic="false"`; `GatewayApi` requires https) |
| C2 | Backend host fixed, redirects disabled | Verified (`BackendPolicy`, `followRedirects(false)`, `followSslRedirects(false)`) |
| C3 | Token in Android Keystore-encrypted storage, backup disabled | Verified (`CredentialStore`, `allowBackup="false"`) |
| C4 | No logging of tokens, OTPs, numbers, bodies | Verified: no `Log.`, `println` or `printStackTrace` in app code. Credential and job `toString()` are redacted |
| C5 | Job ID validated before any path is built | Verified (`Ids.isValidJobId`, `ApiPaths`), with tests |
| C6 | Expiry checked before handoff | Verified: before SENDING, after SENDING, and inside the attempt transaction |
| C7 | Atomic attempt record; no send if persistence fails | Verified in code; the DataStore behaviour itself is not device-tested |
| C8 | UNKNOWN never resent by the device | Verified: `PREVIOUS_ATTEMPT_RECORDED` plus no retry path for UNKNOWN |
| C9 | Revocation (HTTP 401/403) clears the local credential and stops the gateway | Verified in code |
| C10 | Exported components | Only the launcher activity is exported; the service is `exported="false"` |
| C11 | Permissions | SEND_SMS, READ_PHONE_STATE, POST_NOTIFICATIONS, INTERNET, ACCESS_NETWORK_STATE, FOREGROUND_SERVICE, FOREGROUND_SERVICE_DATA_SYNC. Each is used; none is extra |
| C12 | Secrets in the tree | None (scanned for keystores, `google-services.json`, `local.properties`, `.env`, private keys) |
| C13 | Pending queue and attempt log bounded; corrupt entries skipped individually | Verified, with tests |

## D. Concurrency and duplicate risk

| # | Finding | Severity | Status |
|---|---|---|---|
| D1 | Two workers could process one job | Low | Mitigated: one polling coroutine per service; attempt record is atomic; a claimed job is refused if already attempted |
| D2 | Crash after SmsManager call but before result report | Medium | Mitigated: the attempt is recorded before the call, so the job is never sent again. The backend gets UNKNOWN through lease expiry |
| D3 | Crash between record and handoff | Low | Deliberate: treated as attempted, never sent. A missed OTP is preferred to a duplicate |
| D4 | Double-tap on Test SMS | Low | Mitigated: in-flight disable plus persisted cooldown |

## E. Findings deferred for a real device or backend

- Whether `SmsManager` handover and the sent callback behave as described on your SIM and carrier (untested).
- Whether DataStore transactions behave as the fake store in tests (untested on device).
- Behaviour under Doze, OEM battery killers and the Android 15 dataSync time budget (not claimed to be 24/7).
- Lint results (not run).
