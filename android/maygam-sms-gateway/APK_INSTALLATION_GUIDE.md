# APK installation guide — Maygam SMS Gateway

**Status: Production APK builds require configuring `-PMAYGAM_BACKEND_URL=https://<your-verified-maygam-host>/api/v1`.** Debug verification APKs built without a URL start safely in **Backend not configured** mode.

## 1. Get the APK

Route A — GitHub Actions (see GITHUB_BUILD_GUIDE.md):
1. Ensure the repository (`maygams-sms-gateway`) is pushed to GitHub.
2. Actions tab → **Android build** → **Run workflow**.
3. Download the artifact `Maygam-SMS-Gateway-debug-apk` and unzip it.

Route B — Windows with Android Studio:
1. Open the project folder in Android Studio (Ladybug or newer). Accept Gradle sync.
2. In PowerShell inside the project folder run:
   ```powershell
   .\gradlew.bat testDebugUnitTest
   .\gradlew.bat assembleDebug
   ```
3. The APK is at `app\build\outputs\apk\debug\app-debug.apk`.

If either route fails, the first error line is what matters. Send it for a fix.

## 2. Copy the APK to your phone
- USB: connect the phone, choose *File transfer*, copy `app-debug.apk` to the Downloads folder.
- Or send it through a cloud drive you trust.

## 3. Allow installation from the file manager (only for this app)
Android asks when you open the file. Tap **Settings** on the prompt and turn on *Allow from this source* for your file manager only.
Turn it off again afterwards. Do not disable Play Protect or other system protections globally.

## 4. Install
Open `app-debug.apk` → **Install**. If Play Protect warns about an unknown developer, choose *Install anyway* only for this file, because you built it yourself.

## 5. First open and permissions
1. Open **Maygam SMS Gateway**. (If migrating from an older `com.pdtechno.smsgateway` install, uninstall the old app cleanly and pair fresh.)
2. Grant **Send SMS**, **Phone** and **Notifications** when asked.
3. If a permission is refused twice, tap **OPEN APP SETTINGS** and enable it there.
4. Phone settings → Battery → set the app to *Unrestricted* (optional but recommended).

## 6. Test with your own number (no backend needed)
1. Under **Test SMS**, enter your own number in international format, for example `+919876543210`, and tap **SAVE TEST NUMBER**.
2. Choose your SIM if the phone has two.
3. Tap **TEST SMS** once. The button disables while sending.
4. Expected notice: `Test result: SUBMITTED …`. **SUBMITTED only means the carrier accepted the message.** Confirm on your phone that the SMS arrived.
5. Tap again immediately: it must be blocked by the 60-second cooldown. The limit is 5 test SMS per day.

If the SMS does not arrive, check the phone's signal and SIM, then note the status and reason shown.

## 7. Check status and logs
- The Dashboard shows status, internet, SIM, sent/failed counts and the last sync time.
- The app keeps no log file. History lists masked numbers and status only, and it clears when the app closes.
- Do not share screenshots that show full numbers.

## 8. Pairing and customer OTP sending
Backend routes are implemented in `backend/server/`. Pairing requires building the APK with `-PMAYGAM_BACKEND_URL=https://<your-verified-maygam-host>/api/v1` and approving the Direct Connect request (or entering a pairing code) in the Maygam Web Admin Console.

## 9. Uninstall safely
1. Open the app and tap **UNPAIR DEVICE** if it is paired (this asks the backend to revoke the device).
2. Settings → Apps → Maygam SMS Gateway → **Uninstall**.
3. Optional: Settings → Apps → Maygam SMS Gateway → Storage → **Clear data** before uninstalling. This deletes the local token and settings.
4. Turn off *Allow from this source* for your file manager if you enabled it.

## 10. Known limitations
- The gateway does not restart after a phone reboot. Open the app and tap START.
- Android may pause the gateway during Doze or its background time limit. It is not 24/7.
- Only single-segment messages are sent. Long messages are refused.
- A SUBMITTED result is not delivery. Delivery receipts are not used.
