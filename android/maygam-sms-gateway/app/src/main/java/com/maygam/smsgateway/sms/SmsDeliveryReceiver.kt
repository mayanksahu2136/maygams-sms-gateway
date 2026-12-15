package com.maygam.smsgateway.sms

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.maygam.smsgateway.api.GatewayApi
import com.maygam.smsgateway.core.Ids
import com.maygam.smsgateway.core.PendingQueue
import com.maygam.smsgateway.core.PendingReport
import com.maygam.smsgateway.core.ReportStatus
import com.maygam.smsgateway.data.CredentialStore
import com.maygam.smsgateway.data.SettingsRepository
import com.maygam.smsgateway.database.MaygamDatabase
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * Receives genuine carrier SMS delivery receipts (PendingIntent passed to SmsManager).
 * Only records DELIVERED when Android confirms Activity.RESULT_OK from the carrier.
 */
class SmsDeliveryReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != ACTION_SMS_DELIVERED) return
        val jobId = intent.getStringExtra(EXTRA_JOB_ID) ?: return
        if (!Ids.isValidJobId(jobId)) return
        val partIndex = intent.getIntExtra(EXTRA_PART_INDEX, 0)
        val totalParts = intent.getIntExtra(EXTRA_TOTAL_PARTS, 1)
        val ok = resultCode == Activity.RESULT_OK

        // For multi-part SMS, finalize on last segment confirmation (or any failed segment)
        if (ok && partIndex + 1 < totalParts) return

        val pendingResult = goAsync()
        val appContext = context.applicationContext
        CoroutineScope(Dispatchers.IO).launch {
            try {
                val now = System.currentTimeMillis()
                val status = if (ok) ReportStatus.DELIVERED else ReportStatus.FAILED
                val reason = if (ok) null else "DELIVERY_RECEIPT_FAILED"
                val db = MaygamDatabase.get(appContext)
                db.smsActivityDao().updateDelivery(
                    jobId = jobId,
                    status = status.name,
                    reason = reason,
                    updatedAtMs = now,
                    deliveredAtMs = if (ok) now else null,
                )

                val creds = CredentialStore(appContext).load() ?: return@launch
                val api = GatewayApi()
                try {
                    api.reportResult(creds.token, jobId, status, reason)
                } catch (_: Exception) {
                    val settings = SettingsRepository(appContext)
                    val current = PendingQueue.decode(settings.snapshot().pendingRaw).items
                    val (next, _) = PendingQueue.append(
                        current,
                        PendingReport(jobId, status, reason, now),
                    )
                    settings.savePending(PendingQueue.encode(next))
                }
            } finally {
                pendingResult.finish()
            }
        }
    }

    companion object {
        const val ACTION_SMS_DELIVERED = "com.maygam.smsgateway.action.SMS_DELIVERED"
        const val EXTRA_JOB_ID = "job_id"
        const val EXTRA_PART_INDEX = "part_index"
        const val EXTRA_TOTAL_PARTS = "total_parts"
    }
}
