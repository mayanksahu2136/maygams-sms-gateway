package com.pdtechno.smsgateway.service

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.pdtechno.smsgateway.api.GatewayApi
import com.pdtechno.smsgateway.core.ApiException
import com.pdtechno.smsgateway.core.AttemptLog
import com.pdtechno.smsgateway.core.AttemptRecorder
import com.pdtechno.smsgateway.core.Backoff
import com.pdtechno.smsgateway.core.ClaimedJob
import com.pdtechno.smsgateway.core.ConflictException
import com.pdtechno.smsgateway.core.DailyCounter
import com.pdtechno.smsgateway.core.LoopPolicy
import com.pdtechno.smsgateway.core.PendingQueue
import com.pdtechno.smsgateway.core.PendingReport
import com.pdtechno.smsgateway.core.RecordResult
import com.pdtechno.smsgateway.core.Redact
import com.pdtechno.smsgateway.core.ReportStatus
import com.pdtechno.smsgateway.core.SendDecision
import com.pdtechno.smsgateway.core.SendPolicy
import com.pdtechno.smsgateway.core.SendRequest
import com.pdtechno.smsgateway.core.UnauthorizedException
import com.pdtechno.smsgateway.data.CredentialStore
import com.pdtechno.smsgateway.data.SettingsRepository
import com.pdtechno.smsgateway.sms.SimInfo
import com.pdtechno.smsgateway.sms.SmsSender
import com.pdtechno.smsgateway.ui.MainActivity
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.IOException
import java.time.LocalDate

/**
 * Foreground service that runs the gateway while the app process lives, the phone is online and Android allows it.
 *
 * Per-job order (safety-critical):
 *   1. SendPolicy: expiry, previously attempted, recipient/message, permission, SIM, daily limit (read-only check)
 *   2. report SENDING to the backend (if this fails, nothing was sent)
 *   3. expiry re-check
 *   4. AttemptRecorder: atomic commit of the attempt AND the daily counter (re-checks everything, incl. expiry).
 *      If the commit throws, the SMS is NOT sent.
 *   5. SmsManager handover and callback wait. Cancellation or internal error after step 4 is reported UNKNOWN and never retried.
 *
 * Failure handling:
 *  - CancellationException is always rethrown and never swallowed.
 *  - Network and HTTP errors back off (bounded, honouring Retry-After).
 *  - Any other exception is reported to the UI with its class name only (no message text, no OTP), backs off (bounded),
 *    and after [LoopPolicy.MAX_UNEXPECTED_BEFORE_STOP] consecutive ones the gateway stops in ERROR state.
 *  - The UI never shows CONNECTED once the polling coroutine has stopped.
 *
 * START_NOT_STICKY: a killed process does not restart itself; the user taps START again.
 * Android 15 dataSync time budget: onTimeout stops cleanly. This is not 24/7 operation (see docs/FCM_WAKEUP_EVALUATION.md).
 */
class GatewayService : Service() {

    companion object {
        const val ACTION_STOP = "com.pdtechno.smsgateway.action.STOP"
        const val ACTION_EMERGENCY_STOP = "com.pdtechno.smsgateway.action.EMERGENCY_STOP"
        private const val CHANNEL_ID = "pdtechno_gateway"
        private const val NOTIFICATION_ID = 1001
        private const val NO_SIM_RECHECK_MS = 30_000L
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    /** Serialises read-modify-write of the pending queue. Attempt records use their own atomic transaction. */
    private val pendingLock = Mutex()
    private val online = MutableStateFlow(false)
    private var loopJob: Job? = null

    private lateinit var settings: SettingsRepository
    private lateinit var credentials: CredentialStore
    private lateinit var sms: SmsSender
    private lateinit var connectivity: ConnectivityManager

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = refreshOnline()
        override fun onLost(network: Network) = refreshOnline()
        override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) = refreshOnline()
    }

    override fun onCreate() {
        super.onCreate()
        settings = SettingsRepository(this)
        credentials = CredentialStore(this)
        sms = SmsSender(this)
        connectivity = getSystemService(ConnectivityManager::class.java)
        getSystemService(NotificationManager::class.java)?.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, "Gateway status", NotificationManager.IMPORTANCE_LOW)
        )
        connectivity.registerDefaultNetworkCallback(networkCallback)
        refreshOnline()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopGateway("Gateway stopped.")
                return START_NOT_STICKY
            }
            ACTION_EMERGENCY_STOP -> {
                stopGateway("Emergency stop. No SMS will be sent until you start the gateway again.")
                return START_NOT_STICKY
            }
        }
        if (!startAsForeground()) return START_NOT_STICKY
        if (loopJob?.isActive != true) {
            loopJob = scope.launch { guardedLoop() }
        }
        return START_NOT_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    /** Android 15 time budget for dataSync services reached. Stop cleanly; the user taps START to resume. */
    override fun onTimeout(startId: Int, fgsType: Int) {
        stopGateway("Android limited background sync time. Tap START to resume.")
    }

    override fun onDestroy() {
        connectivity.unregisterNetworkCallback(networkCallback)
        scope.cancel()
        super.onDestroy()
    }

    /** Outer guard: nothing escapes the polling coroutine silently. Cancellation is rethrown, never swallowed. */
    private suspend fun guardedLoop() {
        try {
            runLoop()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            stopWithError("Gateway stopped after an internal error (${e.javaClass.simpleName}). Tap START to retry.")
        }
    }

    private fun stopGateway(message: String) {
        loopJob?.cancel()
        loopJob = null
        GatewayState.edit {
            it.copy(status = GatewayStatus.STOPPED, statusMessage = message, backendConnected = false)
        }
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun stopWithError(message: String) {
        loopJob?.cancel()
        loopJob = null
        GatewayState.edit {
            it.copy(status = GatewayStatus.ERROR, statusMessage = message, backendConnected = false)
        }
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    /** Returns false when Android refuses the foreground start (background start restriction, for example). */
    private fun startAsForeground(): Boolean {
        val stopIntent = PendingIntent.getService(
            this, 1,
            Intent(this, GatewayService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE,
        )
        val openIntent = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE,
        )
        val notification: Notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("PDTechno SMS Gateway is running")
            .setContentText("Watching for authorized SMS requests")
            .setSmallIcon(android.R.drawable.stat_sys_upload_done)
            .setOngoing(true)
            .setContentIntent(openIntent)
            .addAction(0, "Stop", stopIntent)
            .build()
        return try {
            ServiceCompat.startForeground(
                this, NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC,
            )
            true
        } catch (e: RuntimeException) {
            // SecurityException, or ForegroundServiceStartNotAllowedException on Android 12+.
            stopWithError("Android did not allow the gateway to run in the background. Open the app and tap START.")
            false
        }
    }

    private fun refreshOnline() {
        val value = internetAvailable()
        online.value = value
        GatewayState.edit { it.copy(internetOnline = value) }
    }

    private fun internetAvailable(): Boolean {
        val caps = connectivity.getNetworkCapabilities(connectivity.activeNetwork) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    }

    private fun hasSmsPermission(): Boolean =
        ContextCompat.checkSelfPermission(this, Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED

    private fun now(): Long = System.currentTimeMillis()

    private suspend fun runLoop() {
        var failures = 0
        var unexpected = 0
        while (true) {
            val creds = credentials.load()
            if (creds == null) {
                stopGateway("This phone is not paired. Pair it first.")
                return
            }
            if (!hasSmsPermission()) {
                stopGateway("SMS permission is missing. Grant it in the app, then tap START.")
                return
            }
            if (!online.value) {
                publish(GatewayStatus.OFFLINE, "No internet. Waiting to reconnect…", backend = false)
                online.first { it }
                failures = 0
            }

            val s = settings.snapshot()
            val sims = SimInfo.list(this)
            try {
                val api = GatewayApi()
                publish(GatewayStatus.CONNECTING, "Connecting to PDTechno backend…", backend = false)
                val heartbeat = api.heartbeat(creds.token, simAvailable = sims.isNotEmpty())
                flushPendingReports(api, creds.token)
                publish(
                    GatewayStatus.CONNECTED,
                    "Connected to PDTechno backend",
                    backend = true,
                    pending = heartbeat.pendingCount,
                    syncedAt = now(),
                )
                if (sims.isEmpty()) {
                    // Claiming jobs with no SIM would fail every OTP. Wait instead.
                    publish(GatewayStatus.ERROR, "No SIM detected. Not requesting jobs.", backend = true)
                    delay(NO_SIM_RECHECK_MS)
                } else {
                    api.nextJob(creds.token)?.let { processJob(api, creds.token, it) }
                    delay(s.pollIntervalSec * 1000L)
                }
                failures = 0
                unexpected = 0
            } catch (e: UnauthorizedException) {
                withContext(Dispatchers.IO) { credentials.clear() }
                stopGateway("Device was revoked or rejected by the backend. Pair again.")
                return
            } catch (e: ConflictException) {
                // A job changed state underneath us. Nothing unsafe happened; poll again normally.
                failures = 0
                delay(s.pollIntervalSec * 1000L)
            } catch (e: ApiException) {
                failures++
                val wait = retryDelay(failures, e.retryAfterSec)
                publish(GatewayStatus.ERROR, "Backend returned HTTP ${e.code}. Retrying in ${wait / 1000} s", backend = false)
                delay(wait)
            } catch (e: IOException) {
                failures++
                val wait = Backoff.delayMs(failures)
                publish(GatewayStatus.ERROR, "Backend unreachable. Retrying in ${wait / 1000} s", backend = false)
                delay(wait)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                unexpected++
                if (LoopPolicy.shouldStop(unexpected)) {
                    stopWithError(
                        "Gateway stopped after $unexpected unexpected errors (${e.javaClass.simpleName}). Tap START to retry."
                    )
                    return
                }
                val wait = LoopPolicy.unexpectedBackoffMs(unexpected)
                publish(
                    GatewayStatus.ERROR,
                    "Unexpected error (${e.javaClass.simpleName}). Retrying in ${wait / 1000} s",
                    backend = false,
                )
                delay(wait)
            }
        }
    }

    private fun retryDelay(failures: Int, retryAfterSec: Long?): Long =
        maxOf(Backoff.delayMs(failures), (retryAfterSec ?: 0L) * 1000L)

    private suspend fun processJob(api: GatewayApi, token: String, job: ClaimedJob) {
        val s = settings.snapshot()
        val sims = SimInfo.list(this)
        val attempted = AttemptLog.decode(s.attemptedRaw)
        val today = LocalDate.now().toString()

        // 1. Read-only policy check. Order: expiry, previously attempted, recipient/message, permission, SIM, limit.
        val decision = SendPolicy.decide(
            SendRequest(
                nowMs = now(),
                expiresAtMs = job.expiresAtMs,
                to = job.to,
                body = job.body,
                smsPermissionGranted = hasSmsPermission(),
                availableSubIds = sims.map { it.subId },
                selectedSubId = s.selectedSubId,
                dailyCounter = DailyCounter.parse(s.dailyCounterRaw),
                today = today,
                dailyLimit = s.dailyLimit,
                alreadyAttempted = job.jobId in attempted,
            )
        )
        val send = when (decision) {
            is SendDecision.Reject -> {
                finish(api, token, job, decision.status, decision.reason)
                return
            }
            is SendDecision.Send -> decision
        }

        // 2. Report SENDING. If this fails, nothing was sent; the backend lease expires safely.
        api.reportResult(token, job.jobId, ReportStatus.SENDING, null)

        // 3. Expiry can pass during the network call.
        if (now() >= job.expiresAtMs) {
            finish(api, token, job, ReportStatus.FAILED, "EXPIRED_BEFORE_SEND")
            return
        }

        // 4. Atomic write-ahead record: attempt + daily counter in one transaction, re-checked inside it.
        val recorded: RecordResult = try {
            AttemptRecorder.record(settings.attemptStore, job.jobId, now(), job.expiresAtMs, today, s.dailyLimit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // The record could not be saved, so the SMS must not be sent.
            finish(api, token, job, ReportStatus.FAILED, "PERSISTENCE_FAILED")
            return
        }
        when (recorded) {
            is RecordResult.Refused -> {
                finish(api, token, job, recorded.status, recorded.reason)
                return
            }
            RecordResult.Recorded -> Unit
        }

        // 5. Carrier handoff. Any interruption after the record is reported UNKNOWN and never retried.
        val outcome = try {
            sms.send(send.subId, job.to, job.body, job.jobId)
        } catch (e: CancellationException) {
            withContext(NonCancellable) {
                finish(api, token, job, ReportStatus.UNKNOWN, "CANCELLED_DURING_SEND")
            }
            throw e
        } catch (e: Exception) {
            withContext(NonCancellable) {
                finish(api, token, job, ReportStatus.UNKNOWN, "SEND_INTERNAL_ERROR")
            }
            throw e
        }
        finish(api, token, job, outcome.status, outcome.reason)
    }

    /** Records the terminal outcome in the UI, then reports it. Unreported results go to the bounded queue. */
    private suspend fun finish(api: GatewayApi, token: String, job: ClaimedJob, status: ReportStatus, reason: String?) {
        val at = now()
        val submitted = status == ReportStatus.SUBMITTED
        GatewayState.edit { st ->
            st.copy(
                sentCount = st.sentCount + (if (submitted) 1 else 0),
                failedCount = st.failedCount + (if (submitted) 0 else 1),
                history = (listOf(
                    HistoryItem(job.jobId, Redact.phone(job.to), status.name, reason, at)
                ) + st.history).take(100),
            )
        }
        try {
            api.reportResult(token, job.jobId, status, reason)
        } catch (e: UnauthorizedException) {
            throw e
        } catch (e: ConflictException) {
            // Backend already holds a final state for this job. Nothing to queue.
        } catch (e: ApiException) {
            if (e.code == 400 || e.code == 422) {
                GatewayState.edit { it.copy(droppedReports = it.droppedReports + 1) }
            } else {
                enqueuePending(PendingReport(job.jobId, status, reason, at))
            }
        } catch (e: IOException) {
            enqueuePending(PendingReport(job.jobId, status, reason, at))
        }
    }

    private suspend fun enqueuePending(report: PendingReport) {
        pendingLock.withLock {
            val current = PendingQueue.decode(settings.snapshot().pendingRaw).items
            val (next, dropped) = PendingQueue.append(current, report)
            settings.savePending(PendingQueue.encode(next))
            GatewayState.edit {
                it.copy(pendingCount = next.size, droppedReports = it.droppedReports + dropped)
            }
        }
    }

    /** Sends queued results in order. Stops at the first transient failure so ordering is preserved. */
    private suspend fun flushPendingReports(api: GatewayApi, token: String) {
        pendingLock.withLock {
            val decoded = PendingQueue.decode(settings.snapshot().pendingRaw)
            if (decoded.items.isEmpty() && decoded.corruptCount == 0) return
            val items = decoded.items
            val remaining = mutableListOf<PendingReport>()
            var dropped = decoded.corruptCount
            var index = 0
            while (index < items.size) {
                val report = items[index]
                try {
                    api.reportResult(token, report.jobId, report.status, report.reason)
                } catch (e: UnauthorizedException) {
                    throw e
                } catch (e: ConflictException) {
                    dropped++ // already final on the backend
                } catch (e: ApiException) {
                    if (e.code == 400 || e.code == 422) {
                        dropped++
                    } else {
                        remaining += items.subList(index, items.size)
                        break
                    }
                } catch (e: IOException) {
                    remaining += items.subList(index, items.size)
                    break
                }
                index++
            }
            settings.savePending(PendingQueue.encode(remaining))
            GatewayState.edit {
                it.copy(pendingCount = remaining.size, droppedReports = it.droppedReports + dropped)
            }
        }
    }

    private fun publish(
        status: GatewayStatus,
        message: String,
        backend: Boolean,
        pending: Int? = null,
        syncedAt: Long? = null,
    ) {
        GatewayState.edit {
            it.copy(
                status = status,
                statusMessage = message,
                internetOnline = online.value,
                backendConnected = backend,
                pendingCount = pending ?: it.pendingCount,
                lastSyncAt = syncedAt ?: it.lastSyncAt,
            )
        }
    }
}
