# GitHub build guide — PDTechno SMS Gateway

This builds the Android debug APK on GitHub's servers. You do not need Android Studio on your PC.
Use a **new, separate, private repository** for this app. Do not put it in your PDTECHNO backend repository.

Cost: GitHub's free plan includes Actions minutes for private repositories (check your account's current allowance on the
Billing page). A run takes roughly 10 to 20 minutes.

## 1. Create a private repository (web browser)

1. Sign in to github.com with your own account.
2. Click **+** (top right) → **New repository**.
3. Repository name: `pdtechno-sms-gateway-android`.
4. Select **Private**.
5. Do **not** tick *Add a README*, *.gitignore* or *license*. Leave the repository empty.
6. Click **Create repository**.

## 2. Upload the project

Option A — browser upload (no tools needed):
1. Unzip `PDTechno-SMS-Gateway-Source.zip` on your PC. You get a folder `PDTechno-SMS-Gateway`.
2. Open the folder. Select **everything inside it**, including the hidden `.github` folder and `.gitattributes`
   (in Windows Explorer: *View → Hidden items*, then select all).
3. In your empty repository click **uploading an existing file**. Drag the selected items into the page.
4. Wait for the upload to finish, then click **Commit changes**.

Option B — git command line (if you have git installed):
```powershell
cd PDTechno-SMS-Gateway
git init
git add .
git commit -m "Initial import of PDTechno SMS Gateway"
git branch -M main
git remote add origin https://github.com/<your-username>/pdtechno-sms-gateway-android.git
git push -u origin main
```
Git asks you to sign in in your own browser or credential prompt. Do not paste passwords or tokens into any chat or file.

Check after upload: the repository root must show `app/`, `gradle/`, `gradlew`, `gradlew.bat`, `settings.gradle.kts` and `.github/workflows/android-build.yml`.

## 3. Run the build

1. Open the **Actions** tab. If GitHub asks you to enable workflows, click the button to enable them.
2. In the left list choose **Android build**.
3. Click **Run workflow** → branch `main` → **Run workflow**.
4. Click the running job to watch the steps.

The job runs, in order: JDK 17 setup, Android SDK 35 setup with licences accepted, unit tests, lint, debug APK build,
APK verification (package name, version, signature), artifact upload, reports upload, and a summary.

## 4. Get the results

On the finished run page, scroll to **Artifacts**:

| Artifact | When it exists | What it is |
|---|---|---|
| `PDTechno-SMS-Gateway-debug-apk` | only if the APK build succeeded | `app-debug.apk` to install on your phone |
| `PDTechno-SMS-Gateway-test-and-lint-reports` | always (even on failure) | HTML and XML test and lint reports |

The **Summary** page of the run shows each step's outcome. A red X means that step failed. The job then fails as a whole.
**No APK artifact means no APK was built.** Do not install anything from a failed run.

Open the failing step's log, scroll to the first line containing `error:` or `FAILED`, and send it to me.

## 5. Install on your phone

Follow `APK_INSTALLATION_GUIDE.md`. Download the artifact on your phone's browser or on your PC and copy `app-debug.apk` to the phone.

## 6. Troubleshooting

- **`Permission denied: ./gradlew`**: the executable bit was lost. The workflow already runs `chmod +x gradlew`. If the error still
  appears, check the repository has `.gitattributes` and that `gradlew` ends with LF line endings.
- **Licence errors**: the workflow accepts licences with `sdkmanager --licenses`. Re-run the workflow.
- **Dependency download errors**: usually temporary. Re-run the workflow.
- **Unit test failures**: the run fails, lint and the APK build still run so you get every report, but **no APK artifact is published**. Read the test report artifact.
- **Lint failures**: the run fails (lint errors are treated as failures). Read the lint report artifact. The APK may still build; it is only published if unit tests and the APK build both passed.
- **Repository not showing the workflow**: the file must be exactly `.github/workflows/android-build.yml` at the repository root.

## 7. What this does NOT do

- It does not deploy anything, does not touch your backend, Render, Supabase, Prisma or email OTP.
- It does not sign a release build. It builds a debug APK signed with the standard debug key.
- It does not verify the app on a phone. Installation and real SMS testing are manual steps on your phone.
