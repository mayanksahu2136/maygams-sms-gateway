# GitHub build guide — Maygam SMS Gateway

This builds the Android debug APK on GitHub's servers from the `maygams-sms-gateway` monorepo (`android/maygam-sms-gateway/`). You do not need Android Studio on your PC.
Use the dedicated private **`maygams-sms-gateway`** repository. Do not mix it with any separate PDTechno website repository.

Cost: GitHub's free plan includes Actions minutes for private repositories (check your account's current allowance on the
Billing page). A run takes roughly 10 to 20 minutes.

## 1. Create a private repository (web browser)

1. Sign in to github.com with your own account.
2. Click **+** (top right) → **New repository**.
3. Repository name: `maygams-sms-gateway`.
4. Select **Private**.
5. Do **not** tick *Add a README*, *.gitignore* or *license*. Leave the repository empty.
6. Click **Create repository**.

## 2. Upload the project

Option A — monorepo root setup:
Ensure the repository root contains `.github/workflows/android-build.yml` configured with `working-directory: android/maygam-sms-gateway`, along with `backend/server/`, `render.yaml`, `.gitignore`, `README.md`, and `TEST_REPORT.md`.

Option B — git command line (from the monorepo root, once approved):
```powershell
git init -b main
git add .
git commit -m "Initial import of Maygam SMS Gateway"
git remote add origin https://github.com/<your-username>/maygams-sms-gateway.git
git push -u origin main
```
Git asks you to sign in in your own browser or credential prompt. Do not paste passwords or tokens into any chat or file.

Check after upload: the repository root must show `android/maygam-sms-gateway/`, `backend/server/`, `render.yaml`, `.gitignore`, and `.github/workflows/android-build.yml`.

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
| `Maygam-SMS-Gateway-debug-apk` | only if the APK build succeeded | `app-debug.apk` to install on your phone |
| `Maygam-SMS-Gateway-test-and-lint-reports` | always (even on failure) | HTML and XML test and lint reports |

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
- **Repository not showing the workflow**: the file must be at `.github/workflows/android-build.yml` at the monorepo repository root.

## 7. What this does NOT do

- It does not deploy anything, does not touch your backend, Render, Supabase, Prisma or email OTP.
- It does not sign a release build. It builds a debug APK signed with the standard debug key.
- It does not verify the app on a phone. Installation and real SMS testing are manual steps on your phone.
