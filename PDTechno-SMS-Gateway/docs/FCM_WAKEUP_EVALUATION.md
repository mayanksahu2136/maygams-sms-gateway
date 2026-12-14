# Evaluation: FCM wake-up for the SMS gateway

Status: **evaluation only. Not implemented in Stage 1. No Firebase project, no google-services.json, no FCM dependency.**

## The problem

The gateway must react to OTP requests while the phone is idle. Today it works like this:
a foreground service keeps a loop running and polls the backend every 15 to 30 seconds.

Android limits this in ways that rule out a true 24/7 promise:

- **dataSync foreground services (Android 15, API 35):** the total runtime is limited to 6 hours in any rolling
  24-hour window. When the budget is used up, the system calls `onTimeout`, and the app must stop the service.
  The app cannot restart a dataSync foreground service from the background once the budget is exhausted.
- **Doze and App Standby:** when the phone is idle and unplugged, network access and timers are deferred.
- **Battery optimization and OEM killers:** some manufacturers kill background services aggressively, even with the
  notification visible.
- **Background-start restrictions (Android 12+):** a service cannot be started from the background, except for specific exemptions.

Therefore the honest claim is: **the gateway works while the app process is alive, the phone is online, and Android
allows it.** Stage 1 does not change that.

## Option A (current): foreground polling

- Pros: no Google dependency, no extra secrets, simple to reason about.
- Cons: subject to the Android 15 time budget; polling uses battery; no wake-up if the process is killed.

## Option B: FCM high-priority data message as a wake-up signal

Flow:
1. The backend creates an SMS job.
2. The backend sends an FCM **high-priority data message** to the registered phone: `{ "type": "sms_job_available" }`.
   The message contains **no OTP, no phone number, no job body**.
3. The app's `FirebaseMessagingService` receives it and starts the gateway foreground service.
4. The service then calls `GET /sms-gateway/jobs/next` exactly as today. The backend remains the source of truth.

Pros:
- Lower battery use, because the phone does not need to poll continuously.
- Can recover after a process kill, if the FCM path is allowed to start a foreground service.

Cons and risks:
- **FCM delivery is best effort.** Delays of minutes are possible, and messages can be dropped.
  OTP latency becomes unpredictable. The user must be told this.
- **Start restrictions still apply.** High-priority FCM messages are one of the Android exemptions that allow starting a
  foreground service from the background. Verify the current rules for the `dataSync` type on the target Android
  version before relying on it. Android 15 also keeps the dataSync time budget, so FCM does not remove that limit.
- **Adds Google dependencies:** Google Play services must be present on the phone, and the backend needs Firebase credentials.
- **Privacy:** push payloads transit Google infrastructure. Keep them content-free (a type and a job ID at most).

## Required Firebase configuration (if Option B is approved)

Nothing here is done. Each item needs your action.

1. Create a Firebase project (or use an existing one) and add an Android app with package `com.pdtechno.smsgateway`.
2. Download `google-services.json` and place it in `app/`. **Do not commit it or put it in the ZIP** if your policy treats it as sensitive.
   (It contains project identifiers, not signing secrets, but keep the repository private.)
3. Add the `com.google.gms.google-services` Gradle plugin and `com.google.firebase:firebase-messaging` (via the Firebase BOM).
4. Add a `FirebaseMessagingService` subclass and declare it in the manifest. Keep it non-exported.
5. Backend: add a route `POST /sms-gateway/devices/push-token` (proposed, not implemented) that stores the FCM registration token
   for the authenticated device. Store it hashed or encrypted; it is a delivery capability.
6. Backend: a server-side Firebase Admin SDK credential (a service account JSON). This is a **secret**: store it only in Render
   environment variables, never in git, never in the app.
7. Backend: send the data message only after a job is committed, and send nothing containing OTP content.

## Recommendation

- Stage 1 (this delivery): keep Option A. Document the limits honestly.
- Stage 2 (after you approve): add Option B **as an additional wake-up path**, not a replacement. Polling stays as the fallback.
- Measure real OTP latency on your phone for a week before deciding whether the extra Google dependency is worth it.
