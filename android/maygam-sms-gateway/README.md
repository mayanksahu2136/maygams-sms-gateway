# Maygam SMS Gateway (Android App)

Native Kotlin + Jetpack Compose + Material 3 (**Theme B: White + Blue with Navigation Drawer**) SMS Gateway Android application (`com.maygam.smsgateway`).

- **Application ID**: `com.maygam.smsgateway` (`versionCode = 3`, `versionName = "1.1.0"`)
- **Compatibility**: minSdk 26 (Android 8.0) · compileSdk 35 · targetSdk 35 · AGP 8.7.3 · Kotlin 2.0.21

## Architecture

- `presentation/` — `MainViewModel` coordinating state flows, permissions, Direct Connect sessions, Room queries, and service actions.
- `navigation/` & `ui/` — Splash screen + Material 3 `ModalNavigationDrawer` (Home, Direct Connect, SMS Activity, SIM & Device, Connection Diagnostics, Notifications, Settings, About Maygam).
- `api/` & `diagnostics/` — Pin-validated OkHttp client (`BackendPolicy` + `ApiPaths`) and 10-state `ConnectivityManager` network/backend classifier.
- `sms/` — Multi-part `SmsManager` (`divideMessage` + `sendMultipartTextMessage`) + separate `SENT_TO_MODEM` and `DELIVERED` broadcast receipts.
- `database/` & `data/` — Room (`MaygamDatabase`) + DataStore (`SettingsRepository`) + Android Keystore AES-256-GCM (`CredentialStore`).
- `service/` & `workers/` — `GatewayService` (write-ahead attempt logging preventing `UNKNOWN` duplicates), WorkManager `GatewayHeartbeatWorker`, and `BootCompletedReceiver`.

## Release Blocker Note

Update [`BackendPolicy.kt`](app/src/main/java/com/maygam/smsgateway/core/BackendPolicy.kt) (`APPROVED_HOST` and `APPROVED_BASE_URL`) to the verified Maygam Render backend hostname before building or signing a release APK.
