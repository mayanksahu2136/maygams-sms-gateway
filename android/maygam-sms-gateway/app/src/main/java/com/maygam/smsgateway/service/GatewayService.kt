package com.maygam.smsgateway.service

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.maygam.smsgateway.R
import com.maygam.smsgateway.api.BackendConfig
import com.maygam.smsgateway.api.GatewayApi
import com.maygam.smsgateway.core.ApiException
import com.maygam.smsgateway.core.AttemptLog
import com.maygam.smsgateway.core.AttemptRecorder
import com.maygam.smsgateway.core.Backoff
import com.maygam.smsgateway.core.ClaimedJob
import com.maygam.smsgateway.core.ConflictException
import com.maygam.smsgateway.core.DailyCounter
import com.maygam.smsgateway.core.DiagnosticState
import com.maygam.smsgateway.core.LoopPolicy
import com.maygam.smsgateway.core.PendingQueue
import com.maygam.smsgateway.core.PendingReport
import com.maygam.smsgateway.core.RecordResult
import com.maygam.smsgateway.core.Redact
import com.maygam.smsgateway.core.ReportStatus
import com.maygam.smsgateway.core.SendDecision
import com.maygam.smsgateway.core.SendPolicy
import com.maygam.smsgateway.core.SendRequest
import com.maygam.smsgateway.core.UnauthorizedException
import com.maygam.smsgateway.data.CredentialStore
import com.maygam.smsgateway.data.SettingsRepository
import com.maygam.smsgateway.database.AppNotificationEntity
import com.maygam.smsgateway.database.MaygamDatabase
import com.maygam.smsgateway.database.SmsActivityEntity
import com.maygam.smsgateway.diagnostics.DiagnosticClassifier
import com.maygam.smsgateway.diagnostics.NetworkMonitor
import com.maygam.smsgateway.sms.SimInfo
import com.maygam.smsgateway.sms.SmsSender
import com.maygam.smsgateway.ui.MainActivity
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
 * Foreground polling service for active Maygam SMS dispatching.
 * Enforces write-ahead attempt logging to prevent duplicate SMS transmission.
 */
class GatewayService : Service() {

    companion object {
        const val ACTION_STOP = "com.maygam.smsgateway.action.STOP"
        const val ACTION_EMERGENCY_STOP = "com.maygam.smsgateway.action.EMERGENCY_STOP"
        private const val CHANNEL_ID = "maygam_gateway"
        private const val NOTIFICATION_ID = 1001
        private const val NO_SIM_RECHECK_MS = 30_000L
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val pendingLock = Mutex()
    private val online = MutableStateFlow(false)
    private var loopJob: Job? = null

    private lateinit var settings: SettingsRepository
    private lateinit var credentials: CredentialStore
    private lateinit var sms: SmsSender
    private lateinit var db: MaygamDatabase
    private lateinit var networkMonitor: NetworkMonitor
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
        db = MaygamDatabase.get(this)
        networkMonitor = NetworkMonitor(this)
        connectivity = getSystemService(ConnectivityManager::class.java)
        getSystemService(NotificationManager::class.java)?.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, "Maygam Gateway Service", NotificationManager.IMPORTANCE_LOW)
        )
        connectivity.registerDefaultNetworkCallback(networkCallback)
        refreshOnline()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopGateway("Gateway paused")
                return START_NOT_STICKY
            }
            ACTION_EMERGENCY_STOP -> {
                stopGateway("Emergency stop activated. SMS dispatch halted.")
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

    override fun onTimeout(startId: Int, fgsType: Int) {
        scope.launch {
            recordNotification("Background sync limit reached", "Android dataSync foreground limit paused polling. Tap Start to resume.", "WARNING", "SYSTEM")
        }
        stopGateway("Background sync budget paused by Android. Tap Start to resume.")
    }

    override fun onDestroy() {
        runCatching { connectivity.unregisterNetworkCallback(networkCallback) }
        scope.cancel()
        super.onDestroy()
    }

    private suspend fun guardedLoop() {
        try {
            runLoop()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            recordNotification("Gateway encountered an error", "Polling halted (${e.javaClass.simpleName}).", "ERROR", "SYSTEM")
            stopWithError("Gateway paused after an internal error (${e.javaClass.simpleName}).")
        }
    }

    private fun stopGateway(message: String) {
        loopJob?.cancel()
        loopJob = null
        val credsPresent = credentials.load() != null
        GatewayState.edit {
            it.copy(
                status = GatewayStatus.STOPPED,
                diagnosticState = if (credsPresent) DiagnosticState.INTERNET_AVAILABLE else DiagnosticState.DEVICE_NOT_REGISTERED,
                statusMessage = message,
                backendConnected = false,
            )
        }
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun stopWithError(message: String) {
        loopJob?.cancel()
        loopJob = null
        GatewayState.edit {
            it.copy(
                status = GatewayStatus.ERROR,
                statusMessage = message,
                backendConnected = false,
                lastError = message,
            )
        }
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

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
            .setContentTitle("Maygam SMS Gateway")
            .setContentText("Connected & ready for authorized SMS dispatch")
            .setSmallIcon(R.drawable.ic_maygam_logo)
            .setOngoing(true)
            .setContentIntent(openIntent)
            .addAction(0, "Pause", stopIntent)
            .build()
        return try {
            val fgsType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            } else {
                0
            }
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, fgsType)
            true
        } catch (_: RuntimeException) {
            stopWithError("Android prevented background start. Open Maygam and tap Start Gateway.")
            false
        }
    }

    private fun refreshOnline() {
        networkMonitor.refresh()
        val net = networkMonitor.status.value
        online.value = net.internetAvailable
        GatewayState.edit {
            it.copy(
                internetOnline = net.internetAvailable,
                internetValidated = net.internetValidated,
                diagnosticState = if (!net.networkAvailable) DiagnosticState.NO_NETWORK else it.diagnosticState,
            )
        }
    }

    private fun hasSmsPermission(): Boolean =
        ContextCompat.checkSelfPermission(this, Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED

    private fun now(): Long = System.currentTimeMillis()

    private suspend fun runLoop() {
        var failures = 0
        var unexpected = 0
        val api = GatewayApi()

        if (!BackendConfig.isConfigured) {
            stopGateway("Backend not configured. Rebuild with verified MAYGAM_BACKEND_URL.")
            return
        }

        while (true) {
            val creds = credentials.load()
            if (creds == null) {
                stopGateway("Device is not paired. Use Direct Connect to pair.")
                return
            }
            if (!hasSmsPermission()) {
                recordNotification("SMS permission required", "Grant SEND_SMS permission before starting SMS dispatch.", "WARNING", "SYSTEM")
                stopGateway("SEND_SMS permission is required.")
                return
            }
            val netState = networkMonitor.readConnectivityState()
            if (!netState.internetAvailable) {
                val diag = networkMonitor.baseDiagnosticState(netState)
                publish(GatewayStatus.OFFLINE, diag, "No active internet network. Waiting…", backend = false, err = "Network unavailable")
                online.first { it }
                failures = 0
            }

            val s = settings.snapshot()
            val sims = SimInfo.list(this)
            val resolvedSlot = sims.firstOrNull { it.subId == s.selectedSubId }?.slotIndex
            try {
                publish(GatewayStatus.CONNECTING, DiagnosticState.INTERNET_AVAILABLE, "Syncing with Maygam backend…", backend = false)
                val heartbeat = api.heartbeat(
                    token = creds.token,
                    simAvailable = sims.isNotEmpty(),
                    selectedSimSlot = resolvedSlot,
                    sims = sims,
                    lastError = GatewayState.state.value.lastError,
                )
                flushPendingReports(api, creds.token)
                val ts = now()
                publish(
                    status = GatewayStatus.CONNECTED,
                    diag = DiagnosticState.CONNECTED,
                    message = "Connected to Maygam SMS Gateway",
                    backend = true,
                    pending = heartbeat.pendingCount,
                    heartbeatAt = ts,
                    syncedAt = ts,
                    err = null,
                )
                if (sims.isEmpty()) {
                    publish(GatewayStatus.ERROR, DiagnosticState.CONNECTED, "No active SIM detected. Polling paused.", backend = true, err = "SIM unavailable")
                    delay(NO_SIM_RECHECK_MS)
                } else {
                    api.nextJob(creds.token)?.let {
                        val claimedAt = now()
                        GatewayState.edit { st -> st.copy(lastSyncAtMs = claimedAt) }
                        processJob(api, creds.token, it)
                    }
                    delay(s.pollIntervalSec * 1000L)
                }
                failures = 0
                unexpected = 0
            } catch (e: UnauthorizedException) {
                withContext(Dispatchers.IO) { credentials.clear() }
                recordNotification("Device credential rejected", "Maygam backend revoked or rejected this device token. Re-pair via Direct Connect.", "ERROR", "PAIRING")
                GatewayState.edit {
                    it.copy(
                        diagnosticState = DiagnosticState.BACKEND_AUTH_FAILED,
                        lastError = "Device unauthorized (HTTP 401/403)",
                    )
                }
                stopGateway("Device authorization revoked. Re-pair via Direct Connect.")
                return
            } catch (_: ConflictException) {
                failures = 0
                delay(s.pollIntervalSec * 1000L)
            } catch (e: ApiException) {
                failures++
                val wait = retryDelay(failures, e.retryAfterSec)
                val (diag, msg) = DiagnosticClassifier.classifyFailure(networkMonitor.readConnectivityState(), true, e)
                publish(GatewayStatus.RECONNECTING, diag, "${msg ?: "Backend error"}. Retrying in ${wait / 1000}s", backend = false, err = msg)
                delay(wait)
            } catch (e: IOException) {
                failures++
                val wait = Backoff.delayWithJitterMs(failures)
                val (diag, msg) = DiagnosticClassifier.classifyFailure(networkMonitor.readConnectivityState(), true, e)
                publish(GatewayStatus.RECONNECTING, diag, "${msg ?: "Backend unreachable"}. Retrying in ${wait / 1000}s", backend = false, err = msg)
                delay(wait)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                unexpected++
                if (LoopPolicy.shouldStop(unexpected)) {
                    stopWithError("Stopped after $unexpected errors (${e.javaClass.simpleName}).")
                    return
                }
                val wait = LoopPolicy.unexpectedBackoffMs(unexpected)
                publish(GatewayStatus.ERROR, DiagnosticState.RECONNECTING, "Error (${e.javaClass.simpleName}). Retrying in ${wait / 1000}s", backend = false, err = e.javaClass.simpleName)
                delay(wait)
            }
        }
    }

    private fun retryDelay(failures: Int, retryAfterSec: Long?): Long =
        maxOf(Backoff.delayWithJitterMs(failures), (retryAfterSec ?: 0L) * 1000L)

    private suspend fun processJob(api: GatewayApi, token: String, job: ClaimedJob) {
        val s = settings.snapshot()
        val sims = SimInfo.list(this)
        val attempted = AttemptLog.decode(s.attemptedRaw)
        val today = LocalDate.now().toString()

        persistActivity(job, "CLAIMED", null, null)

        val decision = SendPolicy.decide(
            SendRequest(
                nowMs = now(),
                expiresAtMs = job.expiresAtMs,
                to = job.to,
                body = job.body,
                smsPermissionGranted = hasSmsPermission(),
                availableSubIds = sims.map { it.subId },
                selectedSubId = s.selectedSubId,
                systemDefaultSubId = if (s.useSystemDefaultSim) SimInfo.systemDefaultSubId() else null,
                dailyCounter = DailyCounter.parse(s.dailyCounterRaw),
                today = today,
                dailyLimit = s.dailyLimit,
                alreadyAttempted = job.jobId in attempted,
            )
        )
        val send = when (decision) {
            is SendDecision.Reject -> {
                finish(api, token, job, decision.status, decision.reason, null)
                return
            }
            is SendDecision.Send -> decision
        }

        val usedSlot = sims.firstOrNull { it.subId == send.subId }?.slotIndex

        persistActivity(job, "SENDING", null, usedSlot)
        api.reportResult(token, job.jobId, ReportStatus.SENDING, null, usedSlot)

        if (now() >= job.expiresAtMs) {
            finish(api, token, job, ReportStatus.EXPIRED, "EXPIRED_BEFORE_SEND", usedSlot)
            return
        }

        val recorded: RecordResult = try {
            AttemptRecorder.record(settings.attemptStore, job.jobId, now(), job.expiresAtMs, today, s.dailyLimit)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            finish(api, token, job, ReportStatus.FAILED, "PERSISTENCE_FAILED", usedSlot)
            return
        }
        when (recorded) {
            is RecordResult.Refused -> {
                finish(api, token, job, recorded.status, recorded.reason, usedSlot)
                return
            }
            RecordResult.Recorded -> Unit
        }

        val outcome = try {
            sms.send(send.subId, job.to, job.body, job.jobId)
        } catch (e: CancellationException) {
            withContext(NonCancellable) {
                finish(api, token, job, ReportStatus.UNKNOWN, "CANCELLED_DURING_SEND", usedSlot)
            }
            throw e
        } catch (_: Exception) {
            withContext(NonCancellable) {
                finish(api, token, job, ReportStatus.UNKNOWN, "SEND_INTERNAL_ERROR", usedSlot)
            }
            return
        }

        finish(api, token, job, outcome.status, outcome.reason, usedSlot)
    }

    private suspend fun persistActivity(job: ClaimedJob, status: String, reason: String?, simSlotUsed: Int?) {
        val ts = now()
        val existing = db.smsActivityDao().findById(job.jobId)
        db.smsActivityDao().upsert(
            SmsActivityEntity(
                jobId = job.jobId,
                maskedRecipient = Redact.phone(job.to),
                purpose = job.purpose,
                status = status,
                reason = reason,
                segmentCount = job.segmentCount,
                simSlotUsed = simSlotUsed ?: existing?.simSlotUsed,
                createdAtMs = existing?.createdAtMs ?: ts,
                updatedAtMs = ts,
                deliveredAtMs = existing?.deliveredAtMs,
            )
        )
    }

    private suspend fun recordNotification(title: String, message: String, severity: String, category: String) {
        if (!settings.snapshot().notificationsEnabled && severity != "ERROR") return
        db.notificationDao().insert(
            AppNotificationEntity(
                title = title,
                message = message,
                severity = severity,
                category = category,
                createdAtMs = now(),
            )
        )
    }

    private suspend fun finish(
        api: GatewayApi,
        token: String,
        job: ClaimedJob,
        status: ReportStatus,
        reason: String?,
        simSlotUsed: Int?,
    ) {
        val at = now()
        val ok = status == ReportStatus.SENT_TO_MODEM || status == ReportStatus.SUBMITTED || status == ReportStatus.DELIVERED
        persistActivity(job, status.name, reason, simSlotUsed)
        if (status == ReportStatus.FAILED || status == ReportStatus.UNKNOWN) {
            recordNotification(
                title = "SMS ${status.name} (${Redact.phone(job.to)})",
                message = reason ?: "Check SMS Activity for job ${job.jobId}",
                severity = if (status == ReportStatus.UNKNOWN) "WARNING" else "ERROR",
                category = "SMS",
            )
        }
        GatewayState.edit { st ->
            st.copy(
                sentCount = st.sentCount + (if (ok) 1 else 0),
                failedCount = st.failedCount + (if (!ok) 1 else 0),
                history = (listOf(
                    HistoryItem(job.jobId, Redact.phone(job.to), status.name, reason, job.segmentCount, simSlotUsed, at)
                ) + st.history).take(100),
            )
        }
        try {
            api.reportResult(token, job.jobId, status, reason, simSlotUsed)
        } catch (e: UnauthorizedException) {
            throw e
        } catch (_: ConflictException) {
            // Backend already holds a final state
        } catch (e: ApiException) {
            if (e.code == 400 || e.code == 422) {
                GatewayState.edit { it.copy(droppedReports = it.droppedReports + 1) }
            } else {
                enqueuePending(PendingReport(job.jobId, status, reason, at, simSlotUsed))
            }
        } catch (_: IOException) {
            enqueuePending(PendingReport(job.jobId, status, reason, at, simSlotUsed))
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
                    api.reportResult(token, report.jobId, report.status, report.reason, report.simSlotUsed)
                } catch (e: UnauthorizedException) {
                    throw e
                } catch (_: ConflictException) {
                    dropped++
                } catch (e: ApiException) {
                    if (e.code == 400 || e.code == 422) {
                        dropped++
                    } else {
                        remaining += items.subList(index, items.size)
                        break
                    }
                } catch (_: IOException) {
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
        diag: DiagnosticState,
        message: String,
        backend: Boolean,
        pending: Int? = null,
        heartbeatAt: Long? = null,
        syncedAt: Long? = null,
        err: String? = null,
    ) {
        GatewayState.edit {
            it.copy(
                status = status,
                diagnosticState = diag,
                statusMessage = message,
                internetOnline = online.value,
                internetValidated = networkMonitor.status.value.internetValidated,
                backendConnected = backend,
                pendingCount = pending ?: it.pendingCount,
                lastHeartbeatAtMs = heartbeatAt ?: it.lastHeartbeatAtMs,
                lastSyncAtMs = syncedAt ?: it.lastSyncAtMs,
                lastError = err,
            )
        }
    }
}
