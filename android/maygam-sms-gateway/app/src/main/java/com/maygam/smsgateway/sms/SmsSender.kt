package com.maygam.smsgateway.sms

import android.Manifest
import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.telephony.SmsManager
import android.telephony.SubscriptionManager
import androidx.core.content.ContextCompat
import com.maygam.smsgateway.core.ReportStatus
import com.maygam.smsgateway.core.SmsValidation
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull
import java.util.concurrent.atomic.AtomicInteger

data class SimOption(
    val subId: Int,
    val slotIndex: Int,
    val label: String,
    val carrier: String?,
    val isDefaultSms: Boolean,
)

object SimInfo {
    private fun granted(context: Context, permission: String): Boolean =
        ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

    /** Active SIMs. Empty when READ_PHONE_STATE is missing or no SIM is present. */
    fun list(context: Context): List<SimOption> {
        if (!granted(context, Manifest.permission.READ_PHONE_STATE)) return emptyList()
        val manager = context.getSystemService(SubscriptionManager::class.java) ?: return emptyList()
        return try {
            val defaultSms = SubscriptionManager.getDefaultSmsSubscriptionId()
            manager.activeSubscriptionInfoList.orEmpty()
                .filter { it.subscriptionId != SubscriptionManager.INVALID_SUBSCRIPTION_ID }
                .sortedBy { it.simSlotIndex }
                .map { info ->
                    SimOption(
                        subId = info.subscriptionId,
                        slotIndex = info.simSlotIndex,
                        label = "SIM ${info.simSlotIndex + 1}",
                        carrier = info.carrierName?.toString()?.takeIf { it.isNotBlank() },
                        isDefaultSms = info.subscriptionId == defaultSms,
                    )
                }
        } catch (_: SecurityException) {
            emptyList()
        }
    }

    fun systemDefaultSubId(): Int? {
        val id = SubscriptionManager.getDefaultSmsSubscriptionId()
        return if (id == SubscriptionManager.INVALID_SUBSCRIPTION_ID) null else id
    }
}

/**
 * status is SENT_TO_MODEM (accepted by local radio/carrier stack, NOT recipient delivery),
 * FAILED, or UNKNOWN (timeout after modem handoff — never auto-retried).
 */
data class SendOutcome(
    val status: ReportStatus,
    val reason: String?,
    val segmentCount: Int = 1,
)

class SmsSender(private val context: Context) {

    /**
     * Submits single-part or multi-part SMS through [subId] and waits for all SENT callbacks.
     * Actual recipient delivery receipts are routed separately to [SmsDeliveryReceiver].
     */
    suspend fun send(
        subId: Int,
        to: String,
        body: String,
        key: String,
        timeoutMs: Long = 60_000L,
    ): SendOutcome {
        val validationError = SmsValidation.validate(to, body)
        if (validationError != null) {
            return SendOutcome(ReportStatus.FAILED, validationError)
        }

        val smsManager = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            context.getSystemService(SmsManager::class.java).createForSubscriptionId(subId)
        } else {
            @Suppress("DEPRECATION")
            SmsManager.getSmsManagerForSubscriptionId(subId)
        }
        val parts: ArrayList<String> = smsManager.divideMessage(body)
        if (parts.isEmpty()) {
            return SendOutcome(ReportStatus.FAILED, "EMPTY_BODY")
        }
        val partCount = parts.size
        if (partCount > SmsValidation.MAX_SEGMENTS) {
            return SendOutcome(ReportStatus.FAILED, "BODY_TOO_MANY_SEGMENTS", partCount)
        }

        val action = "com.maygam.smsgateway.SMS_SENT.$key"
        val completion = CompletableDeferred<Pair<Boolean, Int>>()
        val remaining = AtomicInteger(partCount)
        val failedCode = AtomicInteger(Int.MIN_VALUE)

        val receiver = object : BroadcastReceiver() {
            override fun onReceive(ctx: Context?, intent: Intent?) {
                val code = resultCode
                if (code != Activity.RESULT_OK) {
                    failedCode.compareAndSet(Int.MIN_VALUE, code)
                }
                if (remaining.decrementAndGet() <= 0 || code != Activity.RESULT_OK) {
                    val failure = failedCode.get()
                    completion.complete((failure == Int.MIN_VALUE) to failure)
                }
            }
        }

        ContextCompat.registerReceiver(
            context,
            receiver,
            IntentFilter(action),
            ContextCompat.RECEIVER_NOT_EXPORTED,
        )

        return try {
            val sentIntents = ArrayList<PendingIntent>(partCount)
            val deliveryIntents = ArrayList<PendingIntent>(partCount)

            for (idx in 0 until partCount) {
                val sentReqCode = (key + "_sent_" + idx).hashCode()
                val delivReqCode = (key + "_deliv_" + idx).hashCode()

                sentIntents += PendingIntent.getBroadcast(
                    context,
                    sentReqCode,
                    Intent(action).setPackage(context.packageName).putExtra("partIndex", idx),
                    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
                )

                val deliveryIntent = Intent(context, SmsDeliveryReceiver::class.java).apply {
                    setAction(SmsDeliveryReceiver.ACTION_SMS_DELIVERED)
                    putExtra(SmsDeliveryReceiver.EXTRA_JOB_ID, key)
                    putExtra(SmsDeliveryReceiver.EXTRA_PART_INDEX, idx)
                    putExtra(SmsDeliveryReceiver.EXTRA_TOTAL_PARTS, partCount)
                }
                deliveryIntents += PendingIntent.getBroadcast(
                    context,
                    delivReqCode,
                    deliveryIntent,
                    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
                )
            }

            if (partCount == 1) {
                smsManager.sendTextMessage(to, null, parts[0], sentIntents[0], deliveryIntents[0])
            } else {
                smsManager.sendMultipartTextMessage(to, null, parts, sentIntents, deliveryIntents)
            }

            val res = withTimeoutOrNull(timeoutMs) { completion.await() }
            when {
                res == null -> SendOutcome(ReportStatus.UNKNOWN, "SEND_RESULT_TIMEOUT", partCount)
                res.first -> SendOutcome(ReportStatus.SENT_TO_MODEM, null, partCount)
                else -> SendOutcome(ReportStatus.FAILED, mapSmsErrorCode(res.second), partCount)
            }
        } catch (_: SecurityException) {
            SendOutcome(ReportStatus.FAILED, "SEND_PERMISSION_DENIED", partCount)
        } catch (_: IllegalArgumentException) {
            SendOutcome(ReportStatus.FAILED, "SMS_REJECTED", partCount)
        } finally {
            runCatching { context.unregisterReceiver(receiver) }
        }
    }

    private fun mapSmsErrorCode(code: Int): String = when (code) {
        SmsManager.RESULT_ERROR_NO_SERVICE -> "SMS_NO_SERVICE"
        SmsManager.RESULT_ERROR_RADIO_OFF -> "SMS_RADIO_OFF"
        SmsManager.RESULT_ERROR_NULL_PDU -> "SMS_NULL_PDU"
        SmsManager.RESULT_ERROR_LIMIT_EXCEEDED -> "SMS_RATE_LIMIT"
        SmsManager.RESULT_ERROR_GENERIC_FAILURE -> "SMS_GENERIC_FAILURE"
        else -> "SMS_ERROR"
    }
}
