# Test report — Stage 1.1 final safety patch

Legend: **RAN** = executed in this environment and passed. **STATIC** = inspected or scripted, not executed.
**NOT RUN** = could not be executed here and must be run on your machine.

## Summary

| Area | Status | Result |
|---|---|---|
| Pure Kotlin safety logic (`core/`), 14 test classes | **RAN** | **84 passed, 0 failed** |
| Gradle unit tests (`./gradlew testDebugUnitTest`) | **NOT RUN** | Gradle distribution, Google Maven and Maven Central unreachable from the build sandbox |
| Android compilation (`./gradlew assembleDebug`) | **NOT RUN** | No Android SDK in the sandbox; no APK was built |
| Internal import resolution | **STATIC** | 0 unresolved imports across 30+ Kotlin files |
| Missing project-symbol imports | **STATIC** | 0 real cases (3 hits were names inside KDoc comments) |
| Logging calls in app code | **STATIC** | none (`Log.`, `println`, `printStackTrace`) |
| Routes and reason codes vs API_CONTRACT.md | **STATIC** (scripted) | all routes and codes documented; `BackendPolicy` codes are local-only and documented as such |
| Secrets in the source tree and ZIP | **STATIC** | no keystores, `google-services.json`, `local.properties`, `.env`, private keys or key-like values |
| Backend URL fixed, redirects disabled, cleartext off | **STATIC** | confirmed by grep in `GatewayApi.kt` and `AndroidManifest.xml` |

## RAN: pure Kotlin tests (84 passed)

Compiled with the real Kotlin compiler 2.0.21 and executed. JUnit 4 could not be downloaded, so a small JUnit-compatible shim
provided `@Test` and the `Assert` methods used (same semantics). The test sources are the project's real files.

| Class | Tests | New in 1.1 |
|---|---|---|
| `SendPolicyTest` | 14 | |
| `SmsSegmentsTest` | 9 | |
| `BackendPolicyTest` | 10 | |
| `PendingQueueTest` | 6 | |
| `AttemptRecorderTest` | 6 | **yes** |
| `TestSmsPolicyTest` | 8 | **yes** |
| `ApiPathsTest` | 5 | **yes** (malformed job IDs) |
| `SmsValidationTest` | 5 | |
| `AttemptLogTest` | 4 | |
| `DailyCounterTest` | 4 | |
| `ErrorsTest` | 4 | |
| `BackoffTest` | 3 | |
| `LoopPolicyTest` | 3 | **yes** |
| `RedactionTest` | 3 | |
| **Total** | **84** | 22 new |

### What the new tests prove

- **Atomic attempt record (`AttemptRecorderTest`):** a successful record commits the attempt and the daily counter in one commit;
  a failed commit leaves both unchanged and surfaces as an exception (so the caller does not send); a duplicate job is refused as
  UNKNOWN without touching the counter; the daily limit refuses without writing; expiry is checked inside the transaction; the
  counter rolls over on a new day. *The model store used here follows the same all-or-nothing contract as the DataStore
  implementation; the DataStore behaviour itself needs an Android instrumentation test (NOT RUN).*
- **Malformed job IDs (`ApiPathsTest`):** 15 malformed inputs are rejected, including empty, traversal (`../`), slashes, query
  and fragment characters, percent-encoding, spaces, a trailing newline (`job_1\n`, which a non-anchored check would accept),
  a 65-character ID, a Cyrillic look-alike, a NUL byte, and an embedded URL. `resultPath` refuses all of them. Safe paths are checked
  before every request.
- **Test SMS guard (`TestSmsPolicyTest`):** a second tap inside 60 s is blocked with the remaining wait; the 6th send in a day is
  blocked; the count resets on a new day; a clock moving backwards does not block forever; corrupted stored state resets to empty.
- **Loop policy (`LoopPolicyTest`):** unexpected-error backoff stays between 5 s and 5 min for any count (including `Int.MAX_VALUE`);
  the gateway stops after 10 consecutive unexpected errors.

## NOT RUN (must be run on your machine)

1. `./gradlew testDebugUnitTest` — runs the same 84 core tests with real JUnit 4.13.2, plus any Android unit tests.
   Expected: all pass. If a test fails, the output names it.
2. `./gradlew assembleDebug` — the first real compile of the Android code. **Expect a few errors on the first build** (see
   "Compile risks"). An APK exists only after this succeeds.
3. On a device: the manual checklist below.

No APK exists. This report does not claim one.

## Compile risks (Android code, never compiled)

Highest risk first:
1. `data/GatewaySettings.kt`: the anonymous `AttemptStore` object assigns a captured `var` inside the DataStore `edit` lambda and
   reads it after. Should compile; a smart-cast or lambda-type issue is possible.
2. `ui/GatewayScreen.kt`: `when (decision)` with assignment branches (`is Blocked -> notice = if … else …`), `LifecycleEventEffect`,
   `FilterChip`, `RadioButton`, and `try/finally` inside `scope.launch`.
3. `service/GatewayService.kt`: `ServiceCompat.startForeground`; `onTimeout(Int, Int)` override on minSdk 26 (API 34+ method;
   should compile, may raise a lint warning); `stopForeground(Int)`; `catch (e: CancellationException)` ordering.
4. `sms/SmsSender.kt`: `SmsMessage.calculateLength(CharSequence, Boolean)` returns `IntArray`; `getDefaultSmsSubscriptionId()`.
5. `api/GatewayApi.kt`: `Response.peekBody`, generic `withRetries` with a suspend lambda.
6. `data/CredentialStore.kt`: `commit()` return value and `check(ok)`.

## Manual test checklist (on your phone, after a successful build)

1. Install the debug APK. The app opens with status STOPPED and the backend host shown as read-only.
2. Permissions: deny SEND_SMS once and confirm the explanation; grant it and confirm "Granted".
3. Test SMS to your own number. Expect the notice `SUBMITTED` and the SMS on your phone. Tap TEST SMS twice quickly: the second
   tap must be blocked (button disabled while sending, then cooldown message).
4. Tap TEST SMS within 60 s of a successful send: expect the cooldown message with the remaining seconds.
5. Confirm the test SMS body contains no OTP and no job data.
6. Dual SIM: confirm no customer job is sent until a SIM is chosen (requires backend routes).
7. Airplane mode for 2 minutes with the gateway running: status OFFLINE, no crash. Turn it off: reconnects.
8. Emergency stop during a running gateway: status STOPPED and no further claims.
9. Kill the app from recents: the gateway does not restart by itself; START works again.
10. Revoke from the admin panel (when implemented): next poll shows "revoked" and the credential is cleared.
