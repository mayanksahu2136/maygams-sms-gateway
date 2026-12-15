package com.maygam.smsgateway.diagnostics

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.WifiFind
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
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.maygam.smsgateway.api.BackendConfig
import com.maygam.smsgateway.core.DiagnosticSnapshot
import com.maygam.smsgateway.core.DiagnosticState
import com.maygam.smsgateway.dashboard.formatTimestamp
import com.maygam.smsgateway.service.GatewayUiState
import com.maygam.smsgateway.ui.theme.MaygamCard
import com.maygam.smsgateway.ui.theme.MaygamColors
import com.maygam.smsgateway.ui.theme.PillTone
import com.maygam.smsgateway.ui.theme.StatusPill

@Composable
fun DiagnosticsScreen(
    snapshot: DiagnosticSnapshot,
    gatewayState: GatewayUiState,
    onRunProbe: () -> Unit,
    onRetryGateway: () -> Unit,
) {
    val activeState = if (gatewayState.backendConnected && gatewayState.diagnosticState == DiagnosticState.CONNECTED) {
        DiagnosticState.CONNECTED
    } else {
        snapshot.state
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            MaygamCard(highlighted = true, modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Icon(Icons.Rounded.WifiFind, contentDescription = null, tint = MaygamColors.Primary)
                            Text("Current State", style = MaterialTheme.typography.titleMedium)
                        }
                        StatusPill(
                            text = if (!BackendConfig.isConfigured) "Backend not configured" else activeState.name,
                            tone = when {
                                !BackendConfig.isConfigured -> PillTone.AMBER
                                activeState == DiagnosticState.CONNECTED || activeState == DiagnosticState.INTERNET_AVAILABLE -> PillTone.GREEN
                                activeState == DiagnosticState.RECONNECTING || activeState == DiagnosticState.INTERNET_UNVALIDATED || activeState == DiagnosticState.NETWORK_AVAILABLE || activeState == DiagnosticState.DEVICE_NOT_REGISTERED -> PillTone.AMBER
                                else -> PillTone.RED
                            },
                        )
                    }

                    Text(
                        text = if (BackendConfig.isConfigured) {
                            "Backend Host: ${BackendConfig.hostOrNull}"
                        } else {
                            "Backend not configured (set MAYGAM_BACKEND_URL at build time)"
                        },
                        style = MaterialTheme.typography.bodySmall,
                        fontFamily = FontFamily.Monospace,
                    )
                    snapshot.lastError?.let {
                        Text("Last Error: $it", style = MaterialTheme.typography.bodySmall, color = MaygamColors.Error)
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Button(
                            onClick = onRunProbe,
                            modifier = Modifier.weight(1f),
                            colors = ButtonDefaults.buttonColors(containerColor = MaygamColors.Primary),
                        ) {
                            Icon(Icons.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.size(6.dp))
                            Text("Test Connection")
                        }
                        OutlinedButton(onClick = onRetryGateway, modifier = Modifier.weight(1f)) {
                            Text("Retry Service")
                        }
                    }
                }
            }
        }

        item {
            MaygamCard(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text("Diagnostic Matrix", style = MaterialTheme.typography.titleMedium)
                    DiagRow("Internet Status", if (snapshot.internetValidated) "Validated" else if (snapshot.internetAvailable) "Unvalidated" else "Unavailable")
                    DiagRow("Backend Health (/health)", when (snapshot.backendHealthy) { true -> "Online"; false -> "Unreachable"; null -> "Pending" })
                    DiagRow("API Authentication", when (snapshot.apiAuthenticated) { true -> "Valid"; false -> "Failed / Unpaired"; null -> "Pending" })
                    DiagRow("Device Registration", if (snapshot.deviceRegistered) "Registered" else "Not Registered")
                    DiagRow("Last Heartbeat", formatTimestamp(gatewayState.lastHeartbeatAtMs ?: snapshot.lastHeartbeatAtMs))
                    DiagRow("Last Synchronization", formatTimestamp(gatewayState.lastSyncAtMs ?: snapshot.lastSyncAtMs))
                    DiagRow("Round-Trip Latency", snapshot.latencyMs?.let { "$it ms" } ?: "—")
                    DiagRow("Diagnostic Timestamp", formatTimestamp(snapshot.checkedAtMs))
                }
            }
        }

        item {
            MaygamCard(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text("Supported Connectivity States", style = MaterialTheme.typography.titleMedium)
                    Text(
                        "Internet connectivity and Maygam server availability are measured independently.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    HorizontalDivider(modifier = Modifier.padding(vertical = 4.dp))
                    DiagnosticState.entries.forEach { stateEntry ->
                        val isActive = stateEntry == activeState
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = stateEntry.name,
                                fontFamily = FontFamily.Monospace,
                                style = MaterialTheme.typography.bodySmall,
                                fontWeight = if (isActive) FontWeight.Bold else FontWeight.Normal,
                                color = if (isActive) MaygamColors.Primary else MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            if (isActive) StatusPill("ACTIVE", PillTone.BLUE)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DiagRow(label: String, value: String) {
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold)
    }
}
