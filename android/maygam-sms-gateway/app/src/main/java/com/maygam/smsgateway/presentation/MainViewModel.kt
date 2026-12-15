package com.maygam.smsgateway.presentation

import android.Manifest
import android.app.Application
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.maygam.smsgateway.BuildConfig
import com.maygam.smsgateway.MaygamApp
import com.maygam.smsgateway.api.BackendConfig
import com.maygam.smsgateway.core.DailyCounter
import com.maygam.smsgateway.core.DeviceCredentials
import com.maygam.smsgateway.core.DiagnosticSnapshot
import com.maygam.smsgateway.core.DiagnosticState
import com.maygam.smsgateway.core.PairingSessionInfo
import com.maygam.smsgateway.core.Redact
import com.maygam.smsgateway.core.SendPolicy
import com.maygam.smsgateway.core.SmsValidation
import com.maygam.smsgateway.core.TestSmsDecision
import com.maygam.smsgateway.data.GatewaySettings
import com.maygam.smsgateway.data.ThemePreference
import com.maygam.smsgateway.database.AppNotificationEntity
import com.maygam.smsgateway.database.SmsActivityEntity
import com.maygam.smsgateway.diagnostics.NetworkMonitor
import com.maygam.smsgateway.service.GatewayService
import com.maygam.smsgateway.service.GatewayState
import com.maygam.smsgateway.service.GatewayStatus
import com.maygam.smsgateway.service.GatewayUiState
import com.maygam.smsgateway.sms.SimInfo
import com.maygam.smsgateway.sms.SimOption
import com.maygam.smsgateway.sms.SmsSender
import com.maygam.smsgateway.workers.GatewayHeartbeatWorker
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.time.LocalDate

enum class DirectConnectStage {
    IDLE,
    CHECKING,
    AWAITING_APPROVAL,
    CONNECTED,
    FAILED,
}

data class DirectConnectUiState(
    val stage: DirectConnectStage = DirectConnectStage.IDLE,
    val session: PairingSessionInfo? = null,
    val statusText: String = "Tap Direct Connect to pair this Android phone securely with your Maygam Admin Console.",
    val errorText: String? = null,
    val remainingSeconds: Int = 0,
)

class MainViewModel(application: Application) : AndroidViewModel(application) {

    private val app = application as MaygamApp
    private val container = app.container
    private val api = container.api
    private val settingsRepo = container.settings
    private val credsStore = container.credentials
    private val db = container.database

    val gatewayState: StateFlow<GatewayUiState> = GatewayState.state
    val settings: StateFlow<GatewaySettings> = settingsRepo.flow.stateIn(
        viewModelScope,
        SharingStarted.WhileSubscribed(5_000),
        GatewaySettings(),
    )
    val networkStatus: StateFlow<NetworkMonitor.ConnectivityState> = container.networkMonitor.status
    val diagnostics: StateFlow<DiagnosticSnapshot> = container.diagnosticsRunner.snapshot
    val activities: StateFlow<List<SmsActivityEntity>> = db.smsActivityDao().observeAll().stateIn(
        viewModelScope,
        SharingStarted.WhileSubscribed(5_000),
        emptyList(),
    )
    val notifications: StateFlow<List<AppNotificationEntity>> = db.notificationDao().observeAll().stateIn(
        viewModelScope,
        SharingStarted.WhileSubscribed(5_000),
        emptyList(),
    )
    val unreadNotifications: StateFlow<Int> = db.notificationDao().observeUnreadCount().stateIn(
        viewModelScope,
        SharingStarted.WhileSubscribed(5_000),
        0,
    )

    private val _splashDone = MutableStateFlow(false)
    val splashDone: StateFlow<Boolean> = _splashDone.asStateFlow()

    private val _credentials = MutableStateFlow<DeviceCredentials?>(null)
    val credentials: StateFlow<DeviceCredentials?> = _credentials.asStateFlow()

    private val _sims = MutableStateFlow<List<SimOption>>(emptyList())
    val sims: StateFlow<List<SimOption>> = _sims.asStateFlow()

    private val _hasSmsPerm = MutableStateFlow(false)
    val hasSmsPerm: StateFlow<Boolean> = _hasSmsPerm.asStateFlow()

    private val _hasPhonePerm = MutableStateFlow(false)
    val hasPhonePerm: StateFlow<Boolean> = _hasPhonePerm.asStateFlow()

    private val _hasNotifPerm = MutableStateFlow(true)
    val hasNotifPerm: StateFlow<Boolean> = _hasNotifPerm.asStateFlow()

    private val _directConnect = MutableStateFlow(DirectConnectUiState())
    val directConnect: StateFlow<DirectConnectUiState> = _directConnect.asStateFlow()

    private val _actionMessage = MutableStateFlow<String?>(null)
    val actionMessage: StateFlow<String?> = _actionMessage.asStateFlow()

    private var pairingPollJob: Job? = null

    init {
        viewModelScope.launch {
            refreshEnvironment()
            // Bounded startup check: never stall Splash indefinitely even when backend is offline
            withTimeoutOrNull(2_200L) {
                runDiagnostics()
            }
            delay(650L)
            _splashDone.value = true

            val currentSettings = settingsRepo.snapshot()
            if (BackendConfig.isConfigured &&
                currentSettings.autoConnect &&
                _credentials.value != null &&
                _hasSmsPerm.value &&
                gatewayState.value.status == GatewayStatus.STOPPED
            ) {
                startGatewayService()
            }
        }
    }

    fun refreshEnvironment() {
        val ctx = getApplication<Application>()
        val creds = credsStore.load()
        _credentials.value = creds
        _hasSmsPerm.value = ContextCompat.checkSelfPermission(ctx, Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED
        _hasPhonePerm.value = ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED
        _hasNotifPerm.value = if (Build.VERSION.SDK_INT >= 33) {
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        } else true
        _sims.value = SimInfo.list(ctx)
        container.networkMonitor.refresh()
    }

    fun runDiagnostics() {
        viewModelScope.launch {
            refreshEnvironment()
            val snap = container.diagnosticsRunner.runProbe(simAvailable = _sims.value.isNotEmpty())
            val gw = gatewayState.value
            if (gw.status != GatewayStatus.CONNECTED) {
                GatewayState.edit {
                    it.copy(
                        diagnosticState = snap.state,
                        internetOnline = snap.internetAvailable,
                        internetValidated = snap.internetValidated,
                        backendConnected = snap.backendHealthy == true,
                        lastHeartbeatAtMs = snap.lastHeartbeatAtMs ?: it.lastHeartbeatAtMs,
                        lastError = snap.lastError,
                    )
                }
            }
        }
    }

    fun clearActionMessage() {
        _actionMessage.value = null
    }

    fun startDirectConnect(deviceNameInput: String) {
        if (!BackendConfig.isConfigured) {
            _directConnect.value = DirectConnectUiState(
                stage = DirectConnectStage.FAILED,
                statusText = "Backend not configured",
                errorText = "Rebuild this APK with verified MAYGAM_BACKEND_URL before connecting.",
            )
            return
        }
        pairingPollJob?.cancel()
        val deviceName = deviceNameInput.trim().ifEmpty {
            "${Build.MANUFACTURER} ${Build.MODEL}".trim()
        }
        pairingPollJob = viewModelScope.launch {
            refreshEnvironment()
            val net = networkStatus.value
            if (!net.networkAvailable || !net.internetAvailable) {
                _directConnect.value = DirectConnectUiState(
                    stage = DirectConnectStage.FAILED,
                    statusText = "No active internet connection",
                    errorText = "Connect this phone to Wi-Fi or mobile data before starting Direct Connect.",
                )
                return@launch
            }

            _directConnect.value = DirectConnectUiState(
                stage = DirectConnectStage.CHECKING,
                statusText = "Verifying Maygam backend availability…",
            )
            val healthy = runCatching { api.healthCheck() }.getOrDefault(false)
            if (!healthy) {
                _directConnect.value = DirectConnectUiState(
                    stage = DirectConnectStage.FAILED,
                    statusText = "Maygam backend unavailable",
                    errorText = "Could not reach the Maygam SMS Gateway server. Check Connection Diagnostics.",
                )
                return@launch
            }

            val session = try {
                api.startPairingSession(deviceName)
            } catch (e: Exception) {
                _directConnect.value = DirectConnectUiState(
                    stage = DirectConnectStage.FAILED,
                    statusText = "Could not create pairing session",
                    errorText = e.message ?: "Request failed",
                )
                return@launch
            }

            while (System.currentTimeMillis() < session.expiresAtMs) {
                val remSec = ((session.expiresAtMs - System.currentTimeMillis()) / 1000L).toInt().coerceAtLeast(0)
                _directConnect.value = DirectConnectUiState(
                    stage = DirectConnectStage.AWAITING_APPROVAL,
                    session = session,
                    statusText = "Waiting for administrator approval in Maygam Admin Console…",
                    remainingSeconds = remSec,
                )

                val res = runCatching {
                    api.completePairingSession(session.sessionId, session.sessionSecret)
                }.getOrNull()

                if (res != null && res.approved && res.credentials != null) {
                    withContext(Dispatchers.IO) {
                        credsStore.save(res.credentials.deviceId, res.credentials.token)
                        db.notificationDao().insert(
                            AppNotificationEntity(
                                title = "Direct Connect completed",
                                message = "Device paired as $deviceName (${res.credentials.deviceId}).",
                                severity = "SUCCESS",
                                category = "PAIRING",
                                createdAtMs = System.currentTimeMillis(),
                            )
                        )
                    }
                    refreshEnvironment()
                    _directConnect.value = DirectConnectUiState(
                        stage = DirectConnectStage.CONNECTED,
                        statusText = "Phone paired securely with Maygam SMS Gateway.",
                    )
                    if (_hasSmsPerm.value) startGatewayService()
                    runDiagnostics()
                    return@launch
                }

                if (res != null && res.status == "REVOKED") {
                    _directConnect.value = DirectConnectUiState(
                        stage = DirectConnectStage.FAILED,
                        statusText = "Pairing session rejected",
                        errorText = "Administrator rejected this Direct Connect request.",
                    )
                    return@launch
                }
                delay(session.pollIntervalSeconds * 1000L)
            }

            _directConnect.value = DirectConnectUiState(
                stage = DirectConnectStage.FAILED,
                statusText = "Pairing session expired",
                errorText = "Tap Retry Direct Connect to generate a fresh code.",
            )
        }
    }

    fun cancelDirectConnect() {
        pairingPollJob?.cancel()
        val s = _directConnect.value.session
        _directConnect.value = DirectConnectUiState(stage = DirectConnectStage.IDLE)
        if (s != null) {
            viewModelScope.launch(Dispatchers.IO) {
                runCatching { api.cancelPairingSession(s.sessionId, s.sessionSecret) }
            }
        }
    }

    fun pairWithManualCode(code: String, deviceNameInput: String) {
        if (!BackendConfig.isConfigured) {
            _actionMessage.value = "Backend not configured. Set MAYGAM_BACKEND_URL when building APK."
            return
        }
        val cleanCode = code.trim()
        if (cleanCode.length < 4) {
            _actionMessage.value = "Enter a valid pairing code from Maygam Admin Console."
            return
        }
        val deviceName = deviceNameInput.trim().ifEmpty { "${Build.MANUFACTURER} ${Build.MODEL}".trim() }
        viewModelScope.launch {
            _directConnect.value = DirectConnectUiState(
                stage = DirectConnectStage.CHECKING,
                statusText = "Completing manual pairing…",
            )
            try {
                val creds = api.pair(cleanCode, deviceName, BuildConfig.VERSION_NAME)
                withContext(Dispatchers.IO) {
                    credsStore.save(creds.deviceId, creds.token)
                    db.notificationDao().insert(
                        AppNotificationEntity(
                            title = "Manual pairing completed",
                            message = "Device paired as $deviceName.",
                            severity = "SUCCESS",
                            category = "PAIRING",
                            createdAtMs = System.currentTimeMillis(),
                        )
                    )
                }
                refreshEnvironment()
                _directConnect.value = DirectConnectUiState(
                    stage = DirectConnectStage.CONNECTED,
                    statusText = "Phone paired with Maygam SMS Gateway.",
                )
                if (_hasSmsPerm.value) startGatewayService()
                runDiagnostics()
            } catch (e: Exception) {
                _directConnect.value = DirectConnectUiState(
                    stage = DirectConnectStage.FAILED,
                    statusText = "Pairing failed",
                    errorText = e.message ?: "Pairing code rejected or expired.",
                )
            }
        }
    }

    fun disconnectDevice() {
        viewModelScope.launch {
            stopGatewayService()
            val creds = credsStore.load()
            if (creds != null) {
                runCatching { api.revoke(creds.token) }
            }
            withContext(Dispatchers.IO) {
                credsStore.clear()
                db.notificationDao().insert(
                    AppNotificationEntity(
                        title = "Device disconnected",
                        message = "Device credential was revoked and wiped from Android Keystore.",
                        severity = "INFO",
                        category = "PAIRING",
                        createdAtMs = System.currentTimeMillis(),
                    )
                )
            }
            refreshEnvironment()
            _directConnect.value = DirectConnectUiState()
            runDiagnostics()
            _actionMessage.value = "Device disconnected cleanly."
        }
    }

    fun startGatewayService() {
        if (!BackendConfig.isConfigured) {
            _actionMessage.value = "Backend not configured. Set MAYGAM_BACKEND_URL when building APK."
            return
        }
        val ctx = getApplication<Application>()
        refreshEnvironment()
        if (_credentials.value == null) {
            _actionMessage.value = "Pair this phone via Direct Connect first."
            return
        }
        if (!_hasSmsPerm.value) {
            _actionMessage.value = "Grant SEND_SMS permission before starting SMS service."
            return
        }
        val intent = Intent(ctx, GatewayService::class.java)
        runCatching { ContextCompat.startForegroundService(ctx, intent) }
            .onFailure { _actionMessage.value = "Could not start background service (${it.javaClass.simpleName})." }
    }

    fun stopGatewayService() {
        val ctx = getApplication<Application>()
        runCatching {
            ctx.startService(Intent(ctx, GatewayService::class.java).setAction(GatewayService.ACTION_STOP))
        }
    }

    fun selectSim(subId: Int?, useSystemDefault: Boolean) {
        viewModelScope.launch {
            settingsRepo.saveSelectedSub(subId, useSystemDefault)
            _actionMessage.value = if (useSystemDefault && subId == null) {
                "Using system default SMS SIM."
            } else {
                "Selected SIM saved."
            }
        }
    }

    fun savePollInterval(sec: Int) {
        viewModelScope.launch { settingsRepo.savePollInterval(sec) }
    }

    fun saveDailyLimit(limit: Int) {
        viewModelScope.launch { settingsRepo.saveDailyLimit(limit) }
    }

    fun saveTestNumber(number: String) {
        viewModelScope.launch { settingsRepo.saveTestNumber(number) }
    }

    fun sendAuthorizedTestSms(recipient: String) {
        val to = recipient.trim()
        val msg = "Maygam SMS Gateway self-test: SIM connection verified."
        val err = SmsValidation.validate(to, msg)
        if (err != null) {
            _actionMessage.value = "Enter a valid E.164 phone number (e.g., +919876543210)."
            return
        }
        if (!_hasSmsPerm.value) {
            _actionMessage.value = "SEND_SMS permission is required."
            return
        }
        val currentSims = _sims.value
        val s = settings.value
        val decision = SendPolicy.decide(
            com.maygam.smsgateway.core.SendRequest(
                nowMs = System.currentTimeMillis(),
                expiresAtMs = System.currentTimeMillis() + 60_000L,
                to = to,
                body = msg,
                smsPermissionGranted = _hasSmsPerm.value,
                availableSubIds = currentSims.map { it.subId },
                selectedSubId = s.selectedSubId,
                systemDefaultSubId = if (s.useSystemDefaultSim) SimInfo.systemDefaultSubId() else null,
                dailyCounter = DailyCounter.parse(s.dailyCounterRaw),
                today = LocalDate.now().toString(),
                dailyLimit = s.dailyLimit,
                alreadyAttempted = false,
            )
        )
        val subId = when (decision) {
            is com.maygam.smsgateway.core.SendDecision.Send -> decision.subId
            is com.maygam.smsgateway.core.SendDecision.Reject -> {
                _actionMessage.value = "Cannot send test SMS: ${decision.reason}"
                return
            }
        }

        viewModelScope.launch {
            val today = LocalDate.now().toString()
            when (val res = settingsRepo.tryReserveTestSms(System.currentTimeMillis(), today)) {
                is TestSmsDecision.Blocked -> {
                    _actionMessage.value = if (res.retryInMs > 0L) {
                        "Wait ${(res.retryInMs + 999L) / 1000L}s before another self-test SMS."
                    } else {
                        "Daily self-test SMS limit reached."
                    }
                    return@launch
                }
                is TestSmsDecision.Allowed -> Unit
            }

            val testJobId = "self_test_${System.currentTimeMillis()}"
            val out = SmsSender(getApplication()).send(subId, to, msg, testJobId)
            val now = System.currentTimeMillis()
            withContext(Dispatchers.IO) {
                db.smsActivityDao().upsert(
                    SmsActivityEntity(
                        jobId = testJobId,
                        maskedRecipient = Redact.phone(to),
                        purpose = "SELF_TEST",
                        status = out.status.name,
                        reason = out.reason,
                        segmentCount = out.segmentCount,
                        simSlotUsed = currentSims.firstOrNull { it.subId == subId }?.slotIndex,
                        createdAtMs = now,
                        updatedAtMs = now,
                    )
                )
            }
            _actionMessage.value = "Self-test SMS result: ${out.status.name}${out.reason?.let { " ($it)" } ?: ""}"
        }
    }

    fun toggleAutoConnect(enabled: Boolean) {
        viewModelScope.launch { settingsRepo.saveAutoConnect(enabled) }
    }

    fun toggleBackgroundProcessing(enabled: Boolean) {
        viewModelScope.launch {
            settingsRepo.saveBackgroundProcessing(enabled)
            GatewayHeartbeatWorker.schedulePeriodic(getApplication(), enabled)
        }
    }

    fun toggleNotifications(enabled: Boolean) {
        viewModelScope.launch { settingsRepo.saveNotificationsEnabled(enabled) }
    }

    fun setThemePreference(pref: ThemePreference) {
        viewModelScope.launch { settingsRepo.saveThemeMode(pref) }
    }

    fun markNotificationsRead() {
        viewModelScope.launch(Dispatchers.IO) { db.notificationDao().markAllRead() }
    }

    fun clearLocalCache() {
        viewModelScope.launch(Dispatchers.IO) {
            db.smsActivityDao().clearAll()
            db.notificationDao().clearAll()
            _actionMessage.value = "Local SMS activity & alert logs cleared. Device credentials preserved."
        }
    }

    fun todaySentCount(rawCounter: String?): Int =
        DailyCounter.parse(rawCounter).countFor(LocalDate.now().toString())
}
