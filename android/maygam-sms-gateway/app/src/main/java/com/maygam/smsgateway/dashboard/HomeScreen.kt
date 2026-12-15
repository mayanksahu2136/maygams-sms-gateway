package com.maygam.smsgateway.dashboard

import android.text.format.DateUtils
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.maygam.smsgateway.api.BackendConfig
import com.maygam.smsgateway.core.DeviceCredentials
import com.maygam.smsgateway.core.DiagnosticSnapshot
import com.maygam.smsgateway.database.SmsActivityEntity
import com.maygam.smsgateway.service.GatewayStatus
import com.maygam.smsgateway.service.GatewayUiState
import com.maygam.smsgateway.sms.SimOption
import com.maygam.smsgateway.ui.theme.MaygamCard
import com.maygam.smsgateway.ui.theme.MaygamColors
import com.maygam.smsgateway.ui.theme.PillTone
import com.maygam.smsgateway.ui.theme.StatusPill

@Composable
fun HomeScreen(
    state: GatewayUiState,
    diagnostics: DiagnosticSnapshot,
    credentials: DeviceCredentials?,
    sims: List<SimOption>,
    sentToday: Int,
    recentActivities: List<SmsActivityEntity>,
    onOpenDirectConnect: () -> Unit,
    onOpenActivity: () -> Unit,
    onStartGateway: () -> Unit,
    onStopGateway: () -> Unit,
) {
    val queuedCount = recentActivities.count { it.status == "CLAIMED" || it.status == "SENDING" }
    val failedCount = recentActivities.count { it.status == "FAILED" || it.status == "EXPIRED" }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        // Welcome Header
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Welcome to Maygam",
                        style = MaterialTheme.typography.headlineSmall,
                        color = MaterialTheme.colorScheme.onBackground,
                    )
                    Text(
                        text = "Your personal SMS Gateway",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                StatusPill(
                    text = when {
                        !BackendConfig.isConfigured -> "Backend not configured"
                        credentials == null -> "Unpaired"
                        state.status == GatewayStatus.CONNECTED -> "Online"
                        state.status == GatewayStatus.CONNECTING || state.status == GatewayStatus.RECONNECTING -> "Syncing"
                        else -> "Paused"
                    },
                    tone = when {
                        !BackendConfig.isConfigured -> PillTone.AMBER
                        credentials == null -> PillTone.NEUTRAL
                        state.status == GatewayStatus.CONNECTED -> PillTone.GREEN
                        state.status == GatewayStatus.ERROR -> PillTone.RED
                        else -> PillTone.BLUE
                    },
                )
            }
        }

        // Main Connection Card
        item {
            MaygamCard(highlighted = credentials == null, modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = when {
                                    !BackendConfig.isConfigured -> "Backend Not Configured"
                                    state.backendConnected -> "Device Connected"
                                    credentials != null -> "Device Registered"
                                    else -> "Device Not Connected"
                                },
                                style = MaterialTheme.typography.titleLarge,
                                fontWeight = FontWeight.Bold,
                            )
                            Text(
                                text = if (!BackendConfig.isConfigured) {
                                    "Set verified MAYGAM_BACKEND_URL when building this APK."
                                } else {
                                    state.statusMessage
                                },
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Icon(
                            imageVector = if (state.backendConnected) Icons.Rounded.CheckCircle else Icons.Rounded.Warning,
                            contentDescription = null,
                            tint = if (state.backendConnected) MaygamColors.Success else MaygamColors.Primary,
                            modifier = Modifier.size(28.dp),
                        )
                    }

                    HorizontalDivider(color = MaygamColors.Border)

                    KeyValueLine(
                        "Backend Status",
                        when {
                            !BackendConfig.isConfigured -> "Not Configured"
                            diagnostics.backendHealthy == true || state.backendConnected -> "Online"
                            diagnostics.backendHealthy == false -> "Unavailable"
                            else -> "Not Checked"
                        },
                    )
                    KeyValueLine("Registration", credentials?.let { "Paired (${it.deviceId})" } ?: "Unpaired")
                    KeyValueLine("Last Heartbeat", formatTimestamp(state.lastHeartbeatAtMs ?: diagnostics.lastHeartbeatAtMs))
                    KeyValueLine("Last Synchronization", formatTimestamp(state.lastSyncAtMs ?: diagnostics.lastSyncAtMs))

                    Spacer(modifier = Modifier.height(2.dp))

                    if (credentials == null) {
                        Button(
                            onClick = onOpenDirectConnect,
                            modifier = Modifier.fillMaxWidth(),
                            colors = ButtonDefaults.buttonColors(containerColor = MaygamColors.Primary),
                        ) {
                            Icon(Icons.Rounded.Link, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.size(8.dp))
                            Text("DIRECT CONNECT", fontWeight = FontWeight.Bold)
                        }
                    } else {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            val running = state.status == GatewayStatus.CONNECTED ||
                                state.status == GatewayStatus.CONNECTING ||
                                state.status == GatewayStatus.RECONNECTING
                            Button(
                                onClick = if (running) onStopGateway else onStartGateway,
                                modifier = Modifier.weight(1f),
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = if (running) MaygamColors.Error else MaygamColors.Primary,
                                ),
                            ) {
                                Icon(
                                    if (running) Icons.Rounded.Stop else Icons.Rounded.PlayArrow,
                                    contentDescription = null,
                                    modifier = Modifier.size(18.dp),
                                )
                                Spacer(Modifier.size(6.dp))
                                Text(if (running) "Pause Service" else "Start Gateway")
                            }
                            OutlinedButton(onClick = onOpenDirectConnect) {
                                Icon(Icons.Rounded.Link, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.size(6.dp))
                                Text("Direct Connect")
                            }
                        }
                    }
                }
            }
        }

        // Compact 2x2 Statistics Grid
        item {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    CompactStatCard("SMS Sent Today", sentToday.toString(), MaygamColors.Primary, Modifier.weight(1f))
                    CompactStatCard("SMS Queued", queuedCount.toString(), MaygamColors.TextPrimary, Modifier.weight(1f))
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    CompactStatCard(
                        "SMS Failed",
                        failedCount.toString(),
                        if (failedCount > 0) MaygamColors.Error else MaygamColors.TextPrimary,
                        Modifier.weight(1f),
                    )
                    CompactStatCard(
                        "Available SIM",
                        if (sims.isEmpty()) "None" else sims.joinToString(", ") { it.label },
                        if (sims.isNotEmpty()) MaygamColors.Success else MaygamColors.Warning,
                        Modifier.weight(1f),
                    )
                }
            }
        }

        // System Status Section
        item {
            MaygamCard(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text("System Status", style = MaterialTheme.typography.titleMedium)
                    StatusCheckRow("Internet", state.internetOnline, if (state.internetOnline) "Available" else "No Network")
                    StatusCheckRow("Backend", state.backendConnected || diagnostics.backendHealthy == true, if (state.backendConnected || diagnostics.backendHealthy == true) "Healthy" else "Unavailable")
                    StatusCheckRow("Device", credentials != null, if (credentials != null) "Authorized" else "Not Paired")
                    StatusCheckRow(
                        "SMS Service",
                        state.status == GatewayStatus.CONNECTED,
                        when (state.status) {
                            GatewayStatus.CONNECTED -> "Active"
                            GatewayStatus.CONNECTING -> "Starting"
                            GatewayStatus.RECONNECTING -> "Reconnecting"
                            else -> "Paused"
                        },
                    )
                }
            }
        }

        // Recent Activity Card
        item {
            MaygamCard(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("Recent SMS Activity", style = MaterialTheme.typography.titleMedium)
                        OutlinedButton(
                            onClick = onOpenActivity,
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp),
                        ) {
                            Text("View All", style = MaterialTheme.typography.labelMedium)
                        }
                    }

                    if (recentActivities.isEmpty()) {
                        Text(
                            text = "No SMS messages dispatched from this phone yet.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    } else {
                        recentActivities.take(5).forEachIndexed { idx, item ->
                            if (idx > 0) HorizontalDivider(color = MaygamColors.Border)
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(item.maskedRecipient, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
                                    Text(
                                        "${item.purpose} • ${item.segmentCount} seg(s) • ${formatTimestamp(item.updatedAtMs)}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                StatusPill(
                                    text = item.status,
                                    tone = when (item.status) {
                                        "DELIVERED", "SENT_TO_MODEM", "SUBMITTED" -> PillTone.GREEN
                                        "FAILED", "EXPIRED" -> PillTone.RED
                                        "UNKNOWN" -> PillTone.AMBER
                                        else -> PillTone.BLUE
                                    },
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CompactStatCard(label: String, value: String, valueColor: androidx.compose.ui.graphics.Color, modifier: Modifier) {
    MaygamCard(modifier = modifier) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(value, style = MaterialTheme.typography.titleLarge, color = valueColor, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun KeyValueLine(label: String, value: String) {
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun StatusCheckRow(label: String, ok: Boolean, valueText: String) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, style = MaterialTheme.typography.bodyMedium)
        StatusPill(text = valueText, tone = if (ok) PillTone.GREEN else PillTone.NEUTRAL)
    }
}

fun formatTimestamp(ms: Long?): String {
    if (ms == null || ms <= 0L) return "Never"
    return DateUtils.getRelativeTimeSpanString(
        ms,
        System.currentTimeMillis(),
        DateUtils.SECOND_IN_MILLIS,
    ).toString()
}
