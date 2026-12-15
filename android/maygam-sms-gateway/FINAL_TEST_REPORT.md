# Final test report

Legend: **RAN** = executed here and passed · **NOT RUN** = could not be executed here · **STATIC** = inspected or scripted, not executed.

## Build status: BLOCKED

Reason: the build sandbox cannot reach `services.gradle.org`, `dl.google.com`, `maven.google.com`, `repo1.maven.org`,
`plugins.gradle.org` (all HTTP 000 at the time of the check). There is no Android SDK (`ANDROID_HOME` unset) and no `javac` with
Android libraries. Therefore `gradlew.bat assembleDebug`, `testDebugUnitTest` and `lintDebug` **were not run**.

## Tests

| Suite | Status | Result |
|---|---|---|
| Pure Kotlin tests (`core/`, 14 classes) with real kotlinc 2.0.21 and a JUnit-compatible shim | **RAN** | passed=84 failed=0 |
| Gradle / real JUnit 4.13.2 (`testDebugUnitTest`) | **NOT RUN** | Blocked (A1) |
| Android instrumentation tests | **NOT RUN** | None written; need a device |
| Lint (`lintDebug`) | **NOT RUN** | Blocked |
| Manifest and resource XML well-formedness | **STATIC** | manifest, icon, strings, themes parse |
| Internal import resolution and symbol imports | **STATIC** | 0 unresolved (scripted) |
| Logging scan | **STATIC** | none |
| Secret and forbidden-file scan of the ZIP | **STATIC** | none found |

### Requested test cases: status

| # | Case | Status |
|---|---|---|
| 1 | Invalid job ID | RAN (ApiPathsTest, 15 inputs) |
| 2 | Expired job | RAN (SendPolicyTest) |
| 3 | Missing SMS permission | RAN (SendPolicyTest) |
| 4 | Missing SIM | RAN (SendPolicyTest) |
| 5 | Multiple SIM selection | RAN (SendPolicyTest: no selection, explicit, stale) |
| 6 | No internet | NOT RUN (Android connectivity; the loop is not unit-tested) |
| 7 | Internet reconnection | NOT RUN |
| 8 | Duplicate job | RAN (AttemptRecorderTest, SendPolicyTest) |
| 9 | UNKNOWN result | STATIC (mapping in SmsSender and service; not run) |
| 10 | Failed local persistence | RAN with a fake store (AttemptRecorderTest). DataStore itself NOT RUN |
| 11 | Failed SMS submission | STATIC (SmsSender maps errors to FAILED; not run) |
| 12 | Service crash | STATIC (guardedLoop; not run) |
| 13 | Application restart | NOT RUN (needs device) |
| 14 | Corrupted local record | RAN (PendingQueueTest, AttemptLogTest) |
| 15 | Daily SMS limit | RAN (SendPolicyTest, AttemptRecorderTest) |
| 16 | Test SMS cooldown | RAN (TestSmsPolicyTest) |
| 17 | Test SMS daily limit | RAN (TestSmsPolicyTest) |
| 18 | Token revocation | STATIC (401 path); not run |
| 19 | Long SMS | RAN (SmsSegmentsTest, SendPolicyTest oversized) |
| 20 | GSM-7 and UCS-2 | RAN (SmsSegmentsTest) |

Mocks: the attempt store is a hand-written fake with the all-or-nothing contract. It is not a mock framework and it does not prove DataStore behaviour.

## Compile risks (unchanged from TEST_REPORT.md)
The Android source has never been compiled. The likeliest errors are in `GatewayScreen.kt`, `GatewayService.kt`, `SmsSender.kt`,
`GatewayApi.kt` and `GatewaySettings.kt`. See TEST_REPORT.md for the full list.

## Manual device tests (NOT RUN; need your phone and SIM)
See APK_INSTALLATION_GUIDE.md section 6. No SMS sending has been verified on a real phone. Do not treat SMS sending as working until those steps pass.

## APK
**No APK exists.** Nothing was compiled, so nothing was signed or verified.
