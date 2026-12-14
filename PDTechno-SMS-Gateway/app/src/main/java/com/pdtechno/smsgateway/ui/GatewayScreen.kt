package com.pdtechno.smsgateway.ui

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.pdtechno.smsgateway.BuildConfig
import com.pdtechno.smsgateway.api.GatewayApi
import com.pdtechno.smsgateway.core.BackendPolicy
import com.pdtechno.smsgateway.core.SmsSegments
import com.pdtechno.smsgateway.core.TestSmsDecision
import com.pdtechno.smsgateway.core.TestSmsPolicy
import com.pdtechno.smsgateway.core.SmsValidation
import com.pdtechno.smsgateway.data.CredentialStore
import com.pdtechno.smsgateway.data.GatewaySettings
import com.pdtechno.smsgateway.data.SettingsRepository
import com.pdtechno.smsgateway.service.GatewayService
import com.pdtechno.smsgateway.service.GatewayState
import com.pdtechno.smsgateway.service.GatewayStatus
import com.pdtechno.smsgateway.sms.SimInfo
import com.pdtechno.smsgateway.sms.SimOption
import com.pdtechno.smsgateway.sms.SmsSender
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private const val TEST_BODY = "PDTechno SMS Gateway test message. You can ignore this."

@Composable
fun GatewayScreen(onRequestPermissions: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val settingsRepo = remember { SettingsRepository(context) }
    val creds = remember { CredentialStore(context) }
    val settings by settingsRepo.flow.collectAsState(initial = GatewaySettings())
    val ui by GatewayState.state.collectAsState()

    var paired by remember { mutableStateOf(false) }
    var sims by remember { mutableStateOf<List<SimOption>>(emptyList()) }
    var grants by remember { mutableStateOf(permissionStatus(context)) }
    var notice by remember { mutableStateOf<String?>(null) }
    var pairingCode by remember { mutableStateOf("") }
    var testInFlight by remember { mutableStateOf(false) }
    var testNumber by remember(settings.testNumber) { mutableStateOf(settings.testNumber) }
    var dailyLimitText by remember(settings.dailyLimit) { mutableStateOf(settings.dailyLimit.toString()) }

    LaunchedEffect(Unit) {
        withContext(Dispatchers.IO) {
            paired = creds.load() != null
            settingsRepo.removeLegacyBackendUrl()
        }
    }

    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        sims = SimInfo.list(context)
        grants = permissionStatus(context)
    }

    fun serviceIntent(action: String? = null): Intent =
        Intent(context, GatewayService::class.java).apply { if (action != null) this.action = action }

    fun startGateway() {
        when {
            !paired -> notice = "Pair this phone first."
            grants[Manifest.permission.SEND_SMS] != true -> onRequestPermissions()
            else -> try {
                ContextCompat.startForegroundService(context, serviceIntent())
            } catch (e: IllegalStateException) {
                notice = "Android blocked the gateway from starting in the background. Open the app and tap START again."
            }
        }
    }

    fun stopGateway() {
        context.startService(serviceIntent(GatewayService.ACTION_STOP))
    }

    fun emergencyStop() {
        context.startService(serviceIntent(GatewayService.ACTION_EMERGENCY_STOP))
        notice = "Emergency stop sent. Pending requests will not be sent until you start again."
    }

    fun pair() {
        scope.launch {
            try {
                val cred = GatewayApi().pair(pairingCode.trim(), Build.MODEL, BuildConfig.VERSION_NAME)
                withContext(Dispatchers.IO) { creds.save(cred.deviceId, cred.token) }
                pairingCode = ""
                paired = true
                notice = "Device paired successfully."
            } catch (e: Exception) {
                notice = "Pairing failed: ${e.message}"
            }
        }
    }

    fun unpair() {
        scope.launch {
            stopGateway()
            val cred = withContext(Dispatchers.IO) { creds.load() }
            if (cred != null) {
                try {
                    GatewayApi().revoke(cred.token)
                } catch (e: Exception) {
                    notice = "The server could not revoke the device (${e.message}). Local credentials were removed."
                }
            }
            withContext(Dispatchers.IO) { creds.clear() }
            paired = false
        }
    }

    fun sendTestSms() {
        if (testInFlight) return                     // prevents accidental double taps while one is running
        if (grants[Manifest.permission.SEND_SMS] != true) {
            onRequestPermissions()
            return
        }
        SmsValidation.validate(testNumber, TEST_BODY)?.let {
            notice = "Enter your own number in international format, e.g. +919876543210."
            return
        }
        val subId = settings.selectedSubId?.takeIf { id -> sims.any { it.subId == id } }
            ?: sims.singleOrNull()?.subId
        if (subId == null) {
            notice = "Select a SIM first."
            return
        }
        testInFlight = true
        scope.launch {
            try {
                // Reserve first (cooldown + daily test limit), persisted atomically. No reservation means no send.
                val decision = withContext(Dispatchers.IO) {
                    settingsRepo.tryReserveTestSms(System.currentTimeMillis(), LocalDate.now().toString())
                }
                when (decision) {
                    is TestSmsDecision.Blocked -> notice = if (decision.reason == "COOLDOWN") {
                        "Wait ${(decision.retryInMs + 999) / 1000} s before the next test SMS."
                    } else {
                        "Daily test SMS limit (${TestSmsPolicy.DAILY_LIMIT}) reached. Try again tomorrow."
                    }
                    is TestSmsDecision.Allowed -> {
                        val outcome = SmsSender(context).send(subId, testNumber, TEST_BODY, "test-${System.currentTimeMillis()}")
                        notice = "Test result: ${outcome.status.name}${outcome.reason?.let { " ($it)" } ?: ""}. " +
                            "SUBMITTED means the carrier accepted it, not that it arrived."
                    }
                }
            } catch (e: Exception) {
                notice = "Test SMS was not sent (${e.javaClass.simpleName}). Nothing was recorded as sent."
            } finally {
                testInFlight = false
            }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text("PDTechno", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold, color = PdtNavy)
        Text("SMS Gateway · private device", color = PdtGrey)

        notice?.let { Text(it, color = PdtBlue, fontWeight = FontWeight.Medium) }

        SectionCard("Gateway status") {
            Text(ui.status.name, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, color = statusColor(ui.status))
            Text(ui.statusMessage, color = PdtNavy)
            InfoRow("Internet", if (ui.internetOnline) "Online" else "Offline")
            InfoRow("Backend", if (ui.backendConnected) "Connected" else "Not connected")
            InfoRow(
                "SIM",
                if (sims.isEmpty()) "Not available"
                else sims.joinToString { s -> s.label + (s.carrier?.let { " ($it)" } ?: "") },
            )
            InfoRow("SMS sent", ui.sentCount.toString())
            InfoRow("SMS failed", ui.failedCount.toString())
            InfoRow("Pending reports", ui.pendingCount.toString())
            InfoRow("Dropped reports", ui.droppedReports.toString())
            InfoRow("Last sync", ui.lastSyncAt?.let { formatTime(it) } ?: "Never")
        }

        SectionCard("Controls") {
            Button(onClick = { startGateway() }, enabled = paired, modifier = Modifier.fillMaxWidth()) {
                Text("START GATEWAY")
            }
            OutlinedButton(onClick = { stopGateway() }, modifier = Modifier.fillMaxWidth()) {
                Text("STOP GATEWAY")
            }
            Button(
                onClick = { emergencyStop() },
                colors = ButtonDefaults.buttonColors(containerColor = PdtRed),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text("EMERGENCY STOP")
            }
        }

        SectionCard("Permissions") {
            grants.forEach { (permission, granted) ->
                Text(
                    permissionLabel(permission) + ": " + if (granted) "Granted" else "Not granted",
                    fontWeight = FontWeight.Medium,
                )
                Text(permissionExplanation(permission), color = PdtGrey, style = MaterialTheme.typography.bodySmall)
            }
            if (grants.values.any { !it }) {
                OutlinedButton(onClick = onRequestPermissions, modifier = Modifier.fillMaxWidth()) {
                    Text("GRANT PERMISSIONS")
                }
                Text(
                    "Android stops asking after repeated refusals. If a permission is still missing, open app settings.",
                    color = PdtGrey,
                    style = MaterialTheme.typography.bodySmall,
                )
                OutlinedButton(onClick = { openAppSettings(context) }, modifier = Modifier.fillMaxWidth()) {
                    Text("OPEN APP SETTINGS")
                }
            }
        }

        SectionCard("Pairing") {
            if (paired) {
                Text("This phone is paired with PDTechno.", color = PdtGreen, fontWeight = FontWeight.Medium)
                OutlinedButton(onClick = { unpair() }, modifier = Modifier.fillMaxWidth()) {
                    Text("UNPAIR DEVICE")
                }
            } else {
                Text("Generate a one-time pairing code in the PDTechno admin panel, then enter it here.", color = PdtGrey)
                OutlinedTextField(
                    value = pairingCode,
                    onValueChange = { pairingCode = it },
                    label = { Text("Pairing code") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Button(onClick = { pair() }, enabled = pairingCode.isNotBlank(), modifier = Modifier.fillMaxWidth()) {
                    Text("PAIR DEVICE")
                }
            }
        }

        SectionCard("Backend") {
            Text("Fixed to the approved PDTechno backend. It cannot be changed in the app.", color = PdtGrey)
            InfoRow("Host", BackendPolicy.APPROVED_HOST)
            InfoRow("Transport", "HTTPS only, no redirects")
        }

        SectionCard("Settings") {
            Text("Connection check interval", fontWeight = FontWeight.Medium)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(15, 20, 30).forEach { sec ->
                    FilterChip(
                        selected = settings.pollIntervalSec == sec,
                        onClick = { scope.launch { settingsRepo.savePollInterval(sec) } },
                        label = { Text("$sec s") },
                    )
                }
            }

            OutlinedTextField(
                value = dailyLimitText,
                onValueChange = { dailyLimitText = it.filter { c -> c.isDigit() }.take(4) },
                label = { Text("Daily SMS safety limit (1 to 500)") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedButton(
                onClick = {
                    val limit = dailyLimitText.toIntOrNull()
                    if (limit == null || limit !in SettingsRepository.MIN_DAILY_LIMIT..SettingsRepository.MAX_DAILY_LIMIT) {
                        notice = "Daily limit must be between 1 and 500."
                    } else {
                        scope.launch { settingsRepo.saveDailyLimit(limit) }
                        notice = "Daily limit saved."
                    }
                },
            ) { Text("SAVE LIMIT") }

            Text("SIM for sending", fontWeight = FontWeight.Medium)
            if (sims.isEmpty()) {
                Text("No SIM detected. Grant phone permission and insert a SIM.", color = PdtAmber)
            } else {
                sims.forEach { sim ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        RadioButton(
                            selected = settings.selectedSubId == sim.subId,
                            onClick = { scope.launch { settingsRepo.saveSelectedSub(sim.subId) } },
                        )
                        Text(
                            sim.label +
                                (sim.carrier?.let { " · $it" } ?: "") +
                                (if (sim.isDefaultSms) " (phone default for SMS)" else ""),
                        )
                    }
                }
                if (sims.size > 1) {
                    Text(
                        "Dual SIM: choose one explicitly. The gateway will not guess. Jobs are refused until you choose.",
                        color = PdtGrey,
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
            }
        }

        SectionCard("Test SMS") {
            val analysis = SmsSegments.analyze(TEST_BODY)
            Text(
                "Sends only to the number below (your own phone). Test body: ${analysis.units} " +
                    "${analysis.encoding.name} units, ${analysis.segments} segment. " +
                    "Limits: 1 per ${TestSmsPolicy.COOLDOWN_MS / 1000} s, ${TestSmsPolicy.DAILY_LIMIT} per day. " +
                    "Separate from customer OTP jobs and their daily limit.",
                color = PdtGrey,
            )
            OutlinedTextField(
                value = testNumber,
                onValueChange = { testNumber = it.trim() },
                label = { Text("My test number (+country code)") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedButton(onClick = { scope.launch { settingsRepo.saveTestNumber(testNumber) } }) {
                Text("SAVE TEST NUMBER")
            }
            Button(
                onClick = { sendTestSms() },
                enabled = !testInFlight,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(if (testInFlight) "SENDING TEST…" else "TEST SMS")
            }
        }

        SectionCard("SMS history") {
            if (ui.history.isEmpty()) {
                Text("No SMS requests yet. History is kept in memory and clears when the app is closed.", color = PdtGrey)
            } else {
                ui.history.forEach { item ->
                    Column {
                        Text("${item.maskedRecipient} · ${item.status}", fontWeight = FontWeight.Medium)
                        Text(
                            "Request ${item.requestId.take(12)} · ${formatTime(item.timestamp)}",
                            color = PdtGrey,
                            style = MaterialTheme.typography.bodySmall,
                        )
                        item.reason?.let {
                            Text("Reason: $it", color = PdtAmber, style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            }
        }

        Text(
            "Build ${BuildConfig.VERSION_NAME}. SUBMITTED means the carrier accepted the SMS, not that it was delivered.",
            color = PdtGrey,
            style = MaterialTheme.typography.bodySmall,
        )
    }
}

@Composable
private fun SectionCard(title: String, content: @Composable ColumnScope.() -> Unit) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, color = PdtNavy)
            content()
        }
    }
}

@Composable
private fun InfoRow(label: String, value: String) {
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, color = PdtGrey)
        Text(value, fontWeight = FontWeight.Medium, color = PdtNavy)
    }
}

private fun statusColor(status: GatewayStatus): Color = when (status) {
    GatewayStatus.CONNECTED -> PdtGreen
    GatewayStatus.CONNECTING -> PdtBlue
    GatewayStatus.OFFLINE -> PdtAmber
    GatewayStatus.ERROR -> PdtRed
    GatewayStatus.STOPPED -> PdtGrey
}

private fun permissionStatus(context: Context): Map<String, Boolean> =
    MainActivity.requiredPermissions().associateWith {
        ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED
    }

private fun openAppSettings(context: Context) {
    context.startActivity(
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
    )
}

private fun permissionLabel(permission: String): String = when (permission) {
    Manifest.permission.SEND_SMS -> "Send SMS"
    Manifest.permission.READ_PHONE_STATE -> "Phone state (SIM info)"
    Manifest.permission.POST_NOTIFICATIONS -> "Notifications"
    else -> permission
}

private fun permissionExplanation(permission: String): String = when (permission) {
    Manifest.permission.SEND_SMS -> "Needed to send OTP messages through your SIM card."
    Manifest.permission.READ_PHONE_STATE -> "Needed to detect SIM slots and choose the sending SIM."
    Manifest.permission.POST_NOTIFICATIONS -> "Needed to show the ongoing gateway notification (Android 13+)."
    else -> ""
}

private fun formatTime(millis: Long): String =
    DateTimeFormatter.ofPattern("dd MMM HH:mm:ss").withZone(ZoneId.systemDefault()).format(Instant.ofEpochMilli(millis))
