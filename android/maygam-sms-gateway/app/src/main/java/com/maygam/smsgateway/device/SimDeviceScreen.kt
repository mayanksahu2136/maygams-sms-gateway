package com.maygam.smsgateway.device

import android.os.Build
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
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.SimCard
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.maygam.smsgateway.BuildConfig
import com.maygam.smsgateway.core.DeviceCredentials
import com.maygam.smsgateway.data.GatewaySettings
import com.maygam.smsgateway.sms.SimOption
import com.maygam.smsgateway.ui.theme.MaygamCard
import com.maygam.smsgateway.ui.theme.MaygamColors
import com.maygam.smsgateway.ui.theme.PillTone
import com.maygam.smsgateway.ui.theme.StatusPill

@Composable
fun SimDeviceScreen(
    credentials: DeviceCredentials?,
    sims: List<SimOption>,
    settings: GatewaySettings,
    hasSmsPerm: Boolean,
    hasPhonePerm: Boolean,
    hasNotifPerm: Boolean,
    onRequestPermissions: () -> Unit,
    onSelectSim: (subId: Int?, useSystemDefault: Boolean) -> Unit,
    onTestNumberChange: (String) -> Unit,
    onSendTestSms: (String) -> Unit,
) {
    var testRecipient by remember(settings.testNumber) { mutableStateOf(settings.testNumber) }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        // Device Info Card
        item {
            MaygamCard(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text("Device Identity", style = MaterialTheme.typography.titleMedium)
                    InfoRow("Device Name", "${Build.MANUFACTURER} ${Build.MODEL}")
                    InfoRow("Manufacturer", Build.MANUFACTURER)
                    InfoRow("Model", Build.MODEL)
                    InfoRow("Android Version", "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})")
                    InfoRow("App Version", "${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})")
                    InfoRow(
                        "Registration",
                        credentials?.let { "Registered (${it.deviceId})" } ?: "Unpaired",
                    )
                }
            }
        }

        // Permissions Status
        item {
            MaygamCard(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text("Android Permissions", style = MaterialTheme.typography.titleMedium)
                    PermRow("Send SMS (SEND_SMS)", hasSmsPerm)
                    PermRow("Read SIM Slots (READ_PHONE_STATE)", hasPhonePerm)
                    PermRow("Notifications (POST_NOTIFICATIONS)", hasNotifPerm)
                    if (!hasSmsPerm || !hasPhonePerm || !hasNotifPerm) {
                        OutlinedButton(onClick = onRequestPermissions, modifier = Modifier.fillMaxWidth()) {
                            Text("Request Missing Permissions")
                        }
                    }
                }
            }
        }

        // SIM Selection
        item {
            MaygamCard(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Icons.Rounded.SimCard, contentDescription = null, tint = MaygamColors.Primary)
                        Text("Outgoing SIM Configuration", style = MaterialTheme.typography.titleMedium)
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        RadioButton(
                            selected = settings.useSystemDefaultSim && settings.selectedSubId == null,
                            onClick = { onSelectSim(null, true) },
                        )
                        Column {
                            Text("System default SMS SIM", fontWeight = FontWeight.SemiBold)
                            Text(
                                "Uses Android's default SMS subscription when supported.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }

                    HorizontalDivider(color = MaygamColors.Border)

                    if (sims.isEmpty()) {
                        Text(
                            text = if (!hasPhonePerm) {
                                "Grant READ_PHONE_STATE permission above to inspect SIM 1 / SIM 2 carriers."
                            } else {
                                "No active SIM card detected in this device."
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    } else {
                        sims.forEach { sim ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    RadioButton(
                                        selected = settings.selectedSubId == sim.subId,
                                        onClick = { onSelectSim(sim.subId, false) },
                                    )
                                    Column {
                                        Text("${sim.label} (${sim.carrier ?: "Carrier"})", fontWeight = FontWeight.SemiBold)
                                        Text(
                                            "Slot ${sim.slotIndex + 1} • subId ${sim.subId}" + if (sim.isDefaultSms) " • System Default" else "",
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                }
                                StatusPill("Available", PillTone.GREEN)
                            }
                        }
                    }
                }
            }
        }

        // Self-Test SMS
        item {
            MaygamCard(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Text("Authorized Self-Test SMS", style = MaterialTheme.typography.titleMedium)
                    Text(
                        "Send a controlled self-test message only to your own authorized phone number. Carrier rates apply.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    OutlinedTextField(
                        value = testRecipient,
                        onValueChange = {
                            testRecipient = it
                            onTestNumberChange(it)
                        },
                        label = { Text("Recipient E.164 Number (e.g. +919876543210)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Button(
                        onClick = { onSendTestSms(testRecipient) },
                        modifier = Modifier.fillMaxWidth(),
                        enabled = testRecipient.isNotBlank() && sims.isNotEmpty() && hasSmsPerm,
                    ) {
                        Icon(Icons.AutoMirrored.Rounded.Send, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.size(8.dp))
                        Text("Send Authorized Test SMS")
                    }
                }
            }
        }
    }
}

@Composable
private fun InfoRow(label: String, value: String) {
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun PermRow(label: String, granted: Boolean) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, style = MaterialTheme.typography.bodySmall)
        StatusPill(if (granted) "Granted" else "Missing", if (granted) PillTone.GREEN else PillTone.RED)
    }
}
