package com.maygam.smsgateway.pairing

import android.os.Build
import androidx.compose.foundation.Image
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
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.Key
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.LinkOff
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Security
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.maygam.smsgateway.api.BackendConfig
import com.maygam.smsgateway.core.DeviceCredentials
import com.maygam.smsgateway.presentation.DirectConnectStage
import com.maygam.smsgateway.presentation.DirectConnectUiState
import com.maygam.smsgateway.ui.theme.MaygamCard
import com.maygam.smsgateway.ui.theme.MaygamColors
import com.maygam.smsgateway.ui.theme.PillTone
import com.maygam.smsgateway.ui.theme.QrBitmapGenerator
import com.maygam.smsgateway.ui.theme.StatusPill

@Composable
fun DirectConnectScreen(
    uiState: DirectConnectUiState,
    credentials: DeviceCredentials?,
    hasSmsPermission: Boolean,
    onRequestPermissions: () -> Unit,
    onStartDirectConnect: (deviceName: String) -> Unit,
    onCancelDirectConnect: () -> Unit,
    onManualPair: (code: String, deviceName: String) -> Unit,
    onDisconnect: () -> Unit,
    onStartGateway: () -> Unit,
) {
    var deviceName by remember { mutableStateOf("${Build.MANUFACTURER} ${Build.MODEL}".trim()) }
    var showManualPair by remember { mutableStateOf(false) }
    var manualCode by remember { mutableStateOf("") }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        if (credentials != null && uiState.stage != DirectConnectStage.AWAITING_APPROVAL) {
            item {
                MaygamCard(highlighted = true, modifier = Modifier.fillMaxWidth()) {
                    Column(
                        modifier = Modifier.padding(18.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Icon(
                                Icons.Rounded.CheckCircle,
                                contentDescription = null,
                                tint = MaygamColors.Success,
                                modifier = Modifier.size(30.dp),
                            )
                            Column {
                                Text("Device Connected", style = MaterialTheme.typography.titleLarge)
                                Text(
                                    "Registered ID: ${credentials.deviceId}",
                                    style = MaterialTheme.typography.bodySmall,
                                    fontFamily = FontFamily.Monospace,
                                )
                            }
                        }

                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            StatusPill("Android Keystore Protected", PillTone.GREEN, icon = Icons.Rounded.Security)
                        }

                        if (!hasSmsPermission) {
                            OutlinedButton(
                                onClick = onRequestPermissions,
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text("Grant SMS & Phone Permissions")
                            }
                        } else {
                            Button(
                                onClick = onStartGateway,
                                modifier = Modifier.fillMaxWidth(),
                                colors = ButtonDefaults.buttonColors(containerColor = MaygamColors.Primary),
                            ) {
                                Text("Start SMS Polling & Heartbeat")
                            }
                        }

                        OutlinedButton(
                            onClick = onDisconnect,
                            modifier = Modifier.fillMaxWidth(),
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = MaygamColors.Error),
                        ) {
                            Icon(Icons.Rounded.LinkOff, contentDescription = null, modifier = Modifier.size(17.dp))
                            Spacer(Modifier.size(8.dp))
                            Text("Disconnect & Revoke Device")
                        }
                    }
                }
            }
        } else {
            item {
                MaygamCard(modifier = Modifier.fillMaxWidth()) {
                    Column(
                        modifier = Modifier.padding(18.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Icon(
                            imageVector = when (uiState.stage) {
                                DirectConnectStage.FAILED -> Icons.Rounded.ErrorOutline
                                DirectConnectStage.CONNECTED -> Icons.Rounded.CheckCircle
                                else -> Icons.Rounded.Link
                            },
                            contentDescription = null,
                            tint = when (uiState.stage) {
                                DirectConnectStage.FAILED -> MaygamColors.Error
                                DirectConnectStage.CONNECTED -> MaygamColors.Success
                                else -> MaygamColors.Primary
                            },
                            modifier = Modifier.size(44.dp),
                        )

                        Text(
                            text = when {
                                !BackendConfig.isConfigured -> "Backend Not Configured"
                                uiState.stage == DirectConnectStage.AWAITING_APPROVAL -> "Approve in Maygam Admin Console"
                                uiState.stage == DirectConnectStage.CHECKING -> "Preparing Pairing Session"
                                uiState.stage == DirectConnectStage.FAILED -> "Connection Failed"
                                uiState.stage == DirectConnectStage.CONNECTED -> "Direct Connect Complete"
                                else -> "Device Not Connected"
                            },
                            style = MaterialTheme.typography.titleLarge,
                        )

                        Text(
                            text = if (!BackendConfig.isConfigured) {
                                "No backend server URL is configured in this APK build. Rebuild with MAYGAM_BACKEND_URL=https://<your-maygam-host>/api/v1."
                            } else {
                                uiState.statusText
                            },
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )

                        uiState.errorText?.let { err ->
                            StatusPill(err, PillTone.RED)
                        }

                        when (uiState.stage) {
                            DirectConnectStage.CHECKING -> {
                                CircularProgressIndicator(color = MaygamColors.Primary)
                            }

                            DirectConnectStage.AWAITING_APPROVAL -> {
                                val session = uiState.session
                                if (session != null) {
                                    val qrBitmap = remember(session.qrPayload) {
                                        QrBitmapGenerator.generate(session.qrPayload, 440)
                                    }
                                    qrBitmap?.let { bmp ->
                                        Image(
                                            bitmap = bmp.asImageBitmap(),
                                            contentDescription = "Direct Connect Pairing QR Code",
                                            modifier = Modifier.size(190.dp),
                                        )
                                    }
                                    Text(
                                        text = session.pairingCode,
                                        style = MaterialTheme.typography.headlineSmall,
                                        fontFamily = FontFamily.Monospace,
                                        fontWeight = FontWeight.Bold,
                                        color = MaygamColors.Primary,
                                    )
                                    StatusPill("Expires in ${uiState.remainingSeconds}s", PillTone.BLUE)
                                    Text(
                                        text = "Open Maygam Admin Console -> Android Devices -> Approve session ${session.pairingCode}. Credentials are exchanged securely over HTTPS and never embedded in QR codes.",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }

                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                ) {
                                    OutlinedButton(
                                        onClick = onCancelDirectConnect,
                                        modifier = Modifier.weight(1f),
                                    ) {
                                        Icon(Icons.Rounded.Close, contentDescription = null, modifier = Modifier.size(16.dp))
                                        Spacer(Modifier.size(6.dp))
                                        Text("Cancel")
                                    }
                                    Button(
                                        onClick = { onStartDirectConnect(deviceName) },
                                        modifier = Modifier.weight(1f),
                                    ) {
                                        Icon(Icons.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                                        Spacer(Modifier.size(6.dp))
                                        Text("New Code")
                                    }
                                }
                            }

                            else -> {
                                OutlinedTextField(
                                    value = deviceName,
                                    onValueChange = { deviceName = it },
                                    label = { Text("Device Label") },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth(),
                                )
                                Button(
                                    onClick = {
                                        if (!hasSmsPermission) onRequestPermissions()
                                        onStartDirectConnect(deviceName)
                                    },
                                    enabled = BackendConfig.isConfigured,
                                    modifier = Modifier.fillMaxWidth().height(50.dp),
                                    colors = ButtonDefaults.buttonColors(containerColor = MaygamColors.Primary),
                                ) {
                                    Icon(Icons.Rounded.Link, contentDescription = null)
                                    Spacer(Modifier.size(8.dp))
                                    Text(
                                        if (uiState.stage == DirectConnectStage.FAILED) "RETRY DIRECT CONNECT" else "DIRECT CONNECT",
                                        fontWeight = FontWeight.Bold,
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // Secondary Manual Pairing Code option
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
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Icon(Icons.Rounded.Key, contentDescription = null, tint = MaygamColors.Primary)
                                Text("Manual Pairing Code", style = MaterialTheme.typography.titleMedium)
                            }
                            TextButton(onClick = { showManualPair = !showManualPair }) {
                                Text(if (showManualPair) "Hide" else "Enter Code")
                            }
                        }

                        if (showManualPair) {
                            OutlinedTextField(
                                value = manualCode,
                                onValueChange = { manualCode = it },
                                label = { Text("One-Time Pairing Code") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Button(
                                onClick = { onManualPair(manualCode, deviceName) },
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text("Pair with Manual Code")
                            }
                        }
                    }
                }
            }
        }
    }
}
