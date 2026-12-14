package com.pdtechno.smsgateway.sms

import android.Manifest
import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.telephony.SmsManager
import android.telephony.SmsMessage
import android.telephony.SubscriptionManager
import androidx.core.content.ContextCompat
import com.pdtechno.smsgateway.core.ReportStatus
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull

data class SimOption(
    val subId: Int,
    val label: String,
    val carrier: String?,
    val isDefaultSms: Boolean,
)

object SimInfo {
    private fun granted(context: Context, permission: String): Boolean =
        ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

    /** Active SIMs. Empty when READ_PHONE_STATE is missing, the platform refuses, or no SIM is present. */
    fun list(context: Context): List<SimOption> {
        if (!granted(context, Manifest.permission.READ_PHONE_STATE)) return emptyList()
        val manager = context.getSystemService(SubscriptionManager::class.java) ?: return emptyList()
        return try {
            val defaultSms = SubscriptionManager.getDefaultSmsSubscriptionId()
            manager.activeSubscriptionInfoList.orEmpty()
                .filter { it.subscriptionId != SubscriptionManager.INVALID_SUBSCRIPTION_ID }
                .map { info ->
                    SimOption(
                        subId = info.subscriptionId,
                        label = "SIM ${info.simSlotIndex + 1}",
                        carrier = info.carrierName?.toString(),
                        isDefaultSms = info.subscriptionId == defaultSms,
                    )
                }
        } catch (e: SecurityException) {
            emptyList()
        }
    }
}

/** status is SUBMITTED (accepted by carrier, not delivered), FAILED, or UNKNOWN (no callback in time). */
data class SendOutcome(val status: ReportStatus, val reason: String?)

class SmsSender(private val context: Context) {

    /**
     * Hands one single-segment SMS to the carrier through [subId] and waits for the submission callback.
     * No callback within [timeoutMs] gives UNKNOWN. Callers must never resend an UNKNOWN message automatically.
     */
    suspend fun send(subId: Int, to: String, body: String, key: String, timeoutMs: Long = 60_000L): SendOutcome {
        // Runtime cross-check of the platform's own segment calculation (core already checked this).
        if (SmsMessage.calculateLength(body, false)[0] != 1) {
            return SendOutcome(ReportStatus.FAILED, "BODY_NOT_SINGLE_SEGMENT")
        }

        val action = "com.pdtechno.smsgateway.SMS_SENT.$key"
        val result = CompletableDeferred<Int>()
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(ctx: Context?, intent: Intent?) {
                result.complete(resultCode)
            }
        }
        ContextCompat.registerReceiver(context, receiver, IntentFilter(action), ContextCompat.RECEIVER_NOT_EXPORTED)
        return try {
            val sentIntent = PendingIntent.getBroadcast(
                context,
                key.hashCode(),
                Intent(action).setPackage(context.packageName),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
            SmsManager.getSmsManagerForSubscriptionId(subId).sendTextMessage(to, null, body, sentIntent, null)

            when (withTimeoutOrNull(timeoutMs) { result.await() }) {
                null -> SendOutcome(ReportStatus.UNKNOWN, "SEND_RESULT_TIMEOUT")
                Activity.RESULT_OK -> SendOutcome(ReportStatus.SUBMITTED, null)
                else -> SendOutcome(ReportStatus.FAILED, "SMS_ERROR")
            }
        } catch (e: SecurityException) {
            SendOutcome(ReportStatus.FAILED, "SEND_PERMISSION_DENIED")
        } catch (e: IllegalArgumentException) {
            SendOutcome(ReportStatus.FAILED, "SMS_REJECTED")
        } finally {
            context.unregisterReceiver(receiver)
        }
    }
}
