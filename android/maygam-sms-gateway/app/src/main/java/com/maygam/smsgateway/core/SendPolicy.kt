package com.maygam.smsgateway.core

sealed class SendDecision {
    /** Do not send. [status] is what the job should be reported as. */
    data class Reject(val status: ReportStatus, val reason: String) : SendDecision()

    /** Safe to send through [subId]. */
    data class Send(val subId: Int) : SendDecision()
}

data class SendRequest(
    val nowMs: Long,
    val expiresAtMs: Long,
    val to: String,
    val body: String,
    val smsPermissionGranted: Boolean,
    val availableSubIds: List<Int>,
    val selectedSubId: Int?,
    val systemDefaultSubId: Int? = null,
    val dailyCounter: DailyCounter,
    val today: String,
    val dailyLimit: Int,
    val alreadyAttempted: Boolean,
)

/**
 * Decides whether a claimed job may be sent. Checks run in this exact order and the first failure wins:
 *   1. expiry
 *   2. a previous attempt for this job is recorded on this device (never send twice)
 *   3. recipient and message
 *   4. SMS permission
 *   5. SIM selection
 *   6. daily limit
 * The caller then reports SENDING, re-checks expiry, records the attempt, and only then calls SmsManager.
 */
object SendPolicy {
    fun decide(r: SendRequest): SendDecision {
        if (r.nowMs >= r.expiresAtMs) return SendDecision.Reject(ReportStatus.EXPIRED, "JOB_EXPIRED")

        if (r.alreadyAttempted) return SendDecision.Reject(ReportStatus.UNKNOWN, "PREVIOUS_ATTEMPT_RECORDED")

        SmsValidation.validate(r.to, r.body)?.let { return SendDecision.Reject(ReportStatus.FAILED, it) }

        if (!r.smsPermissionGranted) return SendDecision.Reject(ReportStatus.FAILED, "SEND_PERMISSION_DENIED")

        if (r.availableSubIds.isEmpty()) return SendDecision.Reject(ReportStatus.FAILED, "SIM_UNAVAILABLE")
        val subId = r.selectedSubId?.takeIf { it in r.availableSubIds }
            ?: r.availableSubIds.singleOrNull()
            ?: r.systemDefaultSubId?.takeIf { r.selectedSubId == null && it in r.availableSubIds }
            ?: return SendDecision.Reject(ReportStatus.FAILED, "SIM_NOT_SELECTED")

        if (r.dailyCounter.countFor(r.today) >= r.dailyLimit) {
            return SendDecision.Reject(ReportStatus.FAILED, "DAILY_LIMIT")
        }
        return SendDecision.Send(subId)
    }
}
