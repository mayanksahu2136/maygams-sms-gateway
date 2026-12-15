package com.maygam.smsgateway.about

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.maygam.smsgateway.BuildConfig
import com.maygam.smsgateway.R
import com.maygam.smsgateway.api.BackendConfig
import com.maygam.smsgateway.ui.theme.MaygamCard
import com.maygam.smsgateway.ui.theme.MaygamColors
import com.maygam.smsgateway.ui.theme.PillTone
import com.maygam.smsgateway.ui.theme.StatusPill

@Composable
fun AboutMaygamScreen() {
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            MaygamCard(highlighted = true, modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(18.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Image(
                            painter = painterResource(id = R.drawable.ic_maygam_logo),
                            contentDescription = "Maygam Logo",
                            modifier = Modifier.size(42.dp),
                        )
                        Column {
                            Text("Maygam SMS Gateway", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                            Text("Version ${BuildConfig.VERSION_NAME} (${BuildConfig.APPLICATION_ID})", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    Text(
                        "Independent Android SIM SMS gateway connecting client websites and applications through the Maygam cloud backend using authorized physical SIM hardware.",
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    StatusPill("Independent Product Architecture", PillTone.BLUE)
                }
            }
        }

        item {
            MaygamCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Technical Guarantees", style = MaterialTheme.typography.titleMedium)
                    Text("• Exact write-ahead attempt logging guarantees an UNKNOWN or timed-out SMS is never auto-resent.", style = MaterialTheme.typography.bodySmall)
                    Text("• SENT_TO_MODEM confirms local radio submission; DELIVERED is only recorded on genuine carrier delivery receipt.", style = MaterialTheme.typography.bodySmall)
                    Text("• Multi-part SMS division via SmsManager supports standard and extended GSM-7 / UCS-2 messages safely.", style = MaterialTheme.typography.bodySmall)
                    Text("• Client apps call POST /api/v1/sms/send and never access the phone directly.", style = MaterialTheme.typography.bodySmall)
                }
            }
        }

        item {
            MaygamCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Approved Backend Pinning", style = MaterialTheme.typography.titleMedium)
                    HorizontalDivider(color = MaygamColors.Border)
                    Text(
                        text = BackendConfig.baseUrlOrNull ?: "Backend not configured",
                        fontFamily = FontFamily.Monospace,
                        style = MaterialTheme.typography.bodySmall,
                    )
                    Text(
                        text = if (BackendConfig.isConfigured) {
                            "Bearer tokens are pinned exclusively to ${BackendConfig.hostOrNull} with redirects disabled."
                        } else {
                            "This build has no configured MAYGAM_BACKEND_URL and will not connect to any external host."
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}
