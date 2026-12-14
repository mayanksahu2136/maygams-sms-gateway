# APK build guide (Stage 1 corrected project)

Goal: a debug APK you can install on your own phone. Requires internet access to Google Maven (`dl.google.com`,
`maven.google.com`) and `services.gradle.org` on your computer. Corporate firewalls sometimes block these.

## 1. Prerequisites

- **Android Studio Ladybug 2024.2.1 or newer** (or Meerkat). It bundles JDK 17.
  If you build from the command line, install **JDK 17** and set `JAVA_HOME`.
- Android Studio → *Settings → Languages & Frameworks → Android SDK*:
  - SDK Platforms: **Android 15.0 (API 35)**
  - SDK Tools: **Android SDK Build-Tools**, **Android SDK Platform-Tools** (for `adb`)

## 2. Open the project

1. Unzip `PDTechno-SMS-Gateway-Source.zip`.
2. Android Studio → *Open* → the `PDTechno-SMS-Gateway` folder. Accept the Gradle sync.
   The Gradle wrapper (`gradlew`, `gradlew.bat`, `gradle/wrapper/`) is already included.
3. If sync reports a missing `local.properties`, Android Studio creates it. On the command line, create it yourself:
   `sdk.dir=/path/to/Android/Sdk` (do **not** commit it).

## 3. Run the unit tests

```bash
./gradlew testDebugUnitTest          # macOS / Linux
gradlew.bat testDebugUnitTest        # Windows
```

Expected: all test classes in `com.pdtechno.smsgateway.core` pass (see TEST_REPORT.md for the count from the
sandbox run). Reports: `app/build/reports/tests/testDebugUnitTest/index.html`.

**If a test fails or the project does not compile, paste the first 40 lines of the error to get a fix.**

## 4. Build the debug APK

```bash
./gradlew assembleDebug
```

Output: **`app/build/outputs/apk/debug/app-debug.apk`**. The debug build uses the Android debug key, so no keystore is needed.

## 5. Install on your phone

- **USB:** enable *Developer options → USB debugging*, connect, accept the prompt, then
  `adb install -r app/build/outputs/apk/debug/app-debug.apk`.
- **File:** copy the APK to the phone and allow *Install unknown apps* for the file manager.

## 6. Release APK (optional)

Create a signing key outside the project. **Never put keystores or passwords in the ZIP or in git.**

```bash
keytool -genkeypair -v -keystore ~/pdtechno-gateway.jks -alias pdtechno -keyalg RSA -keysize 4096 -validity 10000
```

Keep the passwords in `~/.gradle/gradle.properties` (outside the project) and add a `signingConfigs` block that reads them.
Signing configuration is intentionally not included. Then `./gradlew assembleRelease`.

## 7. First-run checklist

1. Grant **Send SMS**, **Phone** and **Notifications**. If a permission is refused twice, use **OPEN APP SETTINGS**.
2. Pair with a code from the PDTechno admin panel. (Requires the backend routes; see BACKEND_INTEGRATION.md.)
3. Choose your SIM. On dual-SIM phones you must choose one.
4. Enter **your own** number under *Test SMS* and send a test. Check it arrives. `SUBMITTED` only means the carrier accepted it.
5. Press **START GATEWAY**.
6. Phone settings → Battery → set the app to *Unrestricted* / *Not optimized*. Android 15 may still stop dataSync services
   after its time budget, so expect the gateway to pause sometimes.

## 8. Known build risks (not yet verified by a real build)

See TEST_REPORT.md section "Compile risks". The most likely issues are Compose API names in `GatewayScreen.kt`
and the `ServiceCompat` / `SubscriptionManager` calls. If compilation fails, send the first error.

## 9. Getting the APK without your own computer (GitHub Actions)

`.github/workflows/android-build.yml` builds the debug APK on GitHub's servers.

1. Put this project in a GitHub repository you control (a private one is fine). Do this yourself; nothing was pushed from here.
2. Open the repository's **Actions** tab, choose **Android build**, and press **Run workflow**.
3. When the run succeeds, download the artifact **PDTechno-SMS-Gateway-debug-apk** from the run page and unzip it.
4. Copy `app-debug.apk` to the phone and open it (allow *Install unknown apps* for your file manager when asked).

If the run fails, the log shows the first compile error. Send it to get a fix. The workflow runs the unit tests first, so a failing test also stops the build.
