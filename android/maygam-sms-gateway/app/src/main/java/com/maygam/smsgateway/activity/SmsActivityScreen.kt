package com.maygam.smsgateway.activity

import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.maygam.smsgateway.dashboard.formatTimestamp
import com.maygam.smsgateway.database.SmsActivityEntity
import com.maygam.smsgateway.ui.theme.MaygamCard
import com.maygam.smsgateway.ui.theme.MaygamColors
import com.maygam.smsgateway.ui.theme.PillTone
import com.maygam.smsgateway.ui.theme.StatusPill
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private val ACTIVITY_FILTERS = listOf("All", "Queued", "Sending", "Sent", "Delivered", "Failed", "Unknown")

@Composable
fun SmsActivityScreen(
    items: List<SmsActivityEntity>,
    onRefresh: () -> Unit,
) {
    var selectedFilter by remember { mutableStateOf("All") }
    var search by remember { mutableStateOf("") }
    var inspected by remember { mutableStateOf<SmsActivityEntity?>(null) }

    val filtered = remember(items, selectedFilter, search) {
        val q = search.trim().lowercase(Locale.ROOT)
        items.filter { item ->
            val filterMatch = when (selectedFilter) {
                "All" -> true
                "Queued" -> item.status == "QUEUED" || item.status == "CLAIMED" || item.status == "PENDING"
                "Sending" -> item.status == "SENDING"
                "Sent" -> item.status == "SENT_TO_MODEM" || item.status == "SUBMITTED"
                "Delivered" -> item.status == "DELIVERED"
                "Failed" -> item.status == "FAILED" || item.status == "EXPIRED"
                "Unknown" -> item.status == "UNKNOWN"
                else -> true
            }
            val searchMatch = q.isEmpty() ||
                item.maskedRecipient.lowercase(Locale.ROOT).contains(q) ||
                item.jobId.lowercase(Locale.ROOT).contains(q) ||
                item.purpose.lowercase(Locale.ROOT).contains(q) ||
                (item.reason?.lowercase(Locale.ROOT)?.contains(q) == true)
            filterMatch && searchMatch
        }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        Column(
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                OutlinedTextField(
                    value = search,
                    onValueChange = { search = it },
                    modifier = Modifier.weight(1f),
                    singleLine = true,
                    placeholder = { Text("Search recipient mask, job ID, reason") },
                    leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
                )
                IconButton(onClick = onRefresh) {
                    Icon(Icons.Rounded.Refresh, contentDescription = "Refresh")
                }
            }

            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                ACTIVITY_FILTERS.forEach { label ->
                    FilterChip(
                        selected = selectedFilter == label,
                        onClick = { selectedFilter = label },
                        label = { Text(label) },
                    )
                }
            }
        }

        if (filtered.isEmpty()) {
            Column(
                modifier = Modifier.fillMaxSize().padding(32.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                Text("No SMS activity matching \"$selectedFilter\".", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                items(filtered, key = { it.jobId }) { item ->
                    MaygamCard(
                        modifier = Modifier.fillMaxWidth().clickable { inspected = item },
                    ) {
                        Column(
                            modifier = Modifier.padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column {
                                    Text(item.maskedRecipient, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                                    Text(item.jobId, style = MaterialTheme.typography.bodySmall, fontFamily = FontFamily.Monospace, color = MaterialTheme.colorScheme.onSurfaceVariant)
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
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(
                                    "${item.purpose} • ${item.segmentCount} seg(s)" + (item.simSlotUsed?.let { " • SIM ${it + 1}" } ?: ""),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                Text(formatTimestamp(item.updatedAtMs), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            item.reason?.let { reason ->
                                Text("Detail: $reason", style = MaterialTheme.typography.bodySmall, color = MaygamColors.Error)
                            }
                        }
                    }
                }
            }
        }
    }

    inspected?.let { job ->
        val fmt = remember { SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US) }
        AlertDialog(
            onDismissRequest = { inspected = null },
            confirmButton = { TextButton(onClick = { inspected = null }) { Text("Close") } },
            title = { Text("SMS Dispatch Details") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Job ID: ${job.jobId}", fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodySmall)
                    Text("Recipient: ${job.maskedRecipient}")
                    Text("Status: ${job.status}")
                    Text("Purpose: ${job.purpose}")
                    Text("Segments: ${job.segmentCount}")
                    Text("SIM Used: ${job.simSlotUsed?.let { "SIM ${it + 1}" } ?: "Not assigned"}")
                    Text("Created: ${fmt.format(Date(job.createdAtMs))}")
                    Text("Updated: ${fmt.format(Date(job.updatedAtMs))}")
                    job.deliveredAtMs?.let { d -> Text("Delivered Receipt: ${fmt.format(Date(d))}") }
                    job.reason?.let { r -> Text("Reason: $r", color = MaygamColors.Error) }
                    HorizontalDivider(modifier = Modifier.padding(vertical = 4.dp))
                    Text(
                        text = if (job.status == "UNKNOWN") {
                            "Uncertain dispatch result (UNKNOWN). Maygam never auto-resends UNKNOWN SMS messages to prevent duplicate OTP delivery."
                        } else {
                            "OTP message text is encrypted in transit and never persisted in local device logs."
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            },
        )
    }
}
