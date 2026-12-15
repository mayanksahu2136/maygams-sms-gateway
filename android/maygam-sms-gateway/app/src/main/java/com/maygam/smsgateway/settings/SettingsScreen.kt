package com.maygam.smsgateway.settings

import android.content.Intent
import android.provider.Settings
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.maygam.smsgateway.BuildConfig
import com.maygam.smsgateway.core.DeviceCredentials
import com.maygam.smsgateway.data.GatewaySettings
import com.maygam.smsgateway.data.ThemePreference
import com.maygam.smsgateway.sms.SimOption
import com.maygam.smsgateway.ui.theme.MaygamCard
import com.maygam.smsgateway.ui.theme.MaygamColors

@Composable
fun SettingsScreen(
    settings: GatewaySettings,
    credentials: DeviceCredentials?,
    sims: List<SimOption>,
    onToggleAutoConnect: (Boolean) -> Unit,
    onToggleBackgroundWork: (Boolean) -> Unit,
    onToggleNotifications: (Boolean) -> Unit,
    onSelectTheme: (ThemePreference) -> Unit,
    onOpenSimSettings: () -> Unit,
    onOpenDiagnostics: () -> Unit,
    onClearCache: () -> Unit,
    onDisconnectDevice: () -> Unit,
) {
    val context = LocalContext.current
    var showBatteryDialog by remember { mutableStateOf(false) }
    var showPrivacyDialog by remember { mutableStateOf(false) }
    var showClearConfirm by remember { mutableStateOf(false) }
    var showDisconnectConfirm by remember { mutableStateOf(false) }

    val preferredSimSummary = remember(settings, sims) {
        val selected = sims.firstOrNull { it.subId == settings.selectedSubId }
        selected?.let { "${it.label} (${it.carrier ?: "Carrier"})" } ?: "System default"
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            MaygamCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("Gateway Automation", style = MaterialTheme.typography.titleMedium)

                    ToggleRow(
                        title = "Auto Connect",
                        subtitle = "Automatically resume gateway polling on app startup when paired.",
                        checked = settings.autoConnect,
                        onCheckedChange = onToggleAutoConnect,
                    )
                    HorizontalDivider(color = MaygamColors.Border)
                    ToggleRow(
                        title = "Background Processing",
                        subtitle = "Schedule periodic WorkManager heartbeat and pending delivery sync.",
                        checked = settings.backgroundProcessing,
                        onCheckedChange = onToggleBackgroundWork,
                    )
                    HorizontalDivider(color = MaygamColors.Border)
                    ToggleRow(
                        title = "Notifications",
                        subtitle = "Record pairing updates, SMS errors, and unknown state warnings.",
                        checked = settings.notificationsEnabled,
                        onCheckedChange = onToggleNotifications,
                    )
                }
            }
        }

        item {
            MaygamCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("SIM & Appearance", style = MaterialTheme.typography.titleMedium)

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Preferred SIM", fontWeight = FontWeight.SemiBold)
                            Text(preferredSimSummary, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        OutlinedButton(onClick = onOpenSimSettings) { Text("Change") }
                    }

                    HorizontalDivider(color = MaygamColors.Border)

                    Text("Theme", fontWeight = FontWeight.SemiBold)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        ThemePreference.entries.forEach { pref ->
                            FilterChip(
                                selected = settings.themeMode == pref,
                                onClick = { onSelectTheme(pref) },
                                label = {
                                    Text(
                                        when (pref) {
                                            ThemePreference.SYSTEM -> "System"
                                            ThemePreference.LIGHT -> "Light"
                                            ThemePreference.DARK -> "Dark"
                                        }
                                    )
                                },
                            )
                        }
                    }
                }
            }
        }

        item {
            MaygamCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("System & Maintenance", style = MaterialTheme.typography.titleMedium)

                    OutlinedButton(onClick = { showBatteryDialog = true }, modifier = Modifier.fillMaxWidth()) {
                        Text("Battery Optimization Guidance")
                    }
                    OutlinedButton(onClick = onOpenDiagnostics, modifier = Modifier.fillMaxWidth()) {
                        Text("Open Connection Diagnostics")
                    }
                    OutlinedButton(onClick = { showClearConfirm = true }, modifier = Modifier.fillMaxWidth()) {
                        Text("Clear Local Cache")
                    }
                    if (credentials != null) {
                        OutlinedButton(
                            onClick = { showDisconnectConfirm = true },
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text("Disconnect Device", color = MaygamColors.Error)
                        }
                    }
                }
            }
        }

        item {
            MaygamCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Application Info", style = MaterialTheme.typography.titleMedium)
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("App Version", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text("${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})", fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodySmall)
                    }
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("Application ID", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(BuildConfig.APPLICATION_ID, style = MaterialTheme.typography.bodySmall)
                    }
                    OutlinedButton(onClick = { showPrivacyDialog = true }, modifier = Modifier.fillMaxWidth()) {
                        Text("Privacy Information")
                    }
                }
            }
        }
    }

    if (showBatteryDialog) {
        AlertDialog(
            onDismissRequest = { showBatteryDialog = false },
            confirmButton = {
                TextButton(
                    onClick = {
                        showBatteryDialog = false
                        runCatching {
                            context.startActivity(
                                Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            )
                        }
                    }
                ) { Text("Open Battery Settings") }
            },
            dismissButton = { TextButton(onClick = { showBatteryDialog = false }) { Text("Close") } },
            title = { Text("Battery Optimization Guidance") },
            text = {
                Text(
                    "Android OEMs (Xiaomi, Samsung, Oppo, Vivo, OnePlus, Realme) aggressively suspend background tasks. " +
                        "Setting Maygam SMS Gateway to \"Unrestricted\" battery usage improves reliability, while Android 15 may still limit continuous dataSync foreground sessions."
                )
            },
        )
    }

    if (showPrivacyDialog) {
        AlertDialog(
            onDismissRequest = { showPrivacyDialog = false },
            confirmButton = { TextButton(onClick = { showPrivacyDialog = false }) { Text("OK") } },
            title = { Text("Maygam Privacy Model") },
            text = {
                Text(
                    "1. Device tokens are encrypted with an AES-256-GCM key inside Android Keystore and are never included in QR codes or device backups.\n\n" +
                        "2. OTP message contents are encrypted in transit over HTTPS and never persisted in local device logs or databases; local activity records keep masked phone numbers only.\n\n" +
                        "3. Maygam communicates exclusively with its pinned backend URL (com.maygam.smsgateway)."
                )
            },
        )
    }

    if (showClearConfirm) {
        AlertDialog(
            onDismissRequest = { showClearConfirm = false },
            confirmButton = {
                TextButton(
                    onClick = {
                        showClearConfirm = false
                        onClearCache()
                    }
                ) { Text("Clear Cache") }
            },
            dismissButton = { TextButton(onClick = { showClearConfirm = false }) { Text("Cancel") } },
            title = { Text("Clear Local Cache") },
            text = { Text("Clears local SMS activity history and notification logs. Your Keystore pairing credentials are kept intact.") },
        )
    }

    if (showDisconnectConfirm) {
        AlertDialog(
            onDismissRequest = { showDisconnectConfirm = false },
            confirmButton = {
                TextButton(
                    onClick = {
                        showDisconnectConfirm = false
                        onDisconnectDevice()
                    }
                ) { Text("Disconnect", color = MaygamColors.Error) }
            },
            dismissButton = { TextButton(onClick = { showDisconnectConfirm = false }) { Text("Cancel") } },
            title = { Text("Disconnect Device?") },
            text = { Text("Revokes this device's authorization on the Maygam server and clears its Android Keystore credentials.") },
        )
    }
}

@Composable
private fun ToggleRow(
    title: String,
    subtitle: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
            Text(title, fontWeight = FontWeight.SemiBold)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Switch(checked = checked, onCheckedChange = onCheckedChange)
    }
}
