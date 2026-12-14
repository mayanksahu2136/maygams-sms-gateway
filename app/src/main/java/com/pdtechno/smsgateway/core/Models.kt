package com.pdtechno.smsgateway.core

/** Status values the device may report to the backend. Mirrors API_CONTRACT.md. */
enum class ReportStatus { SENDING, SUBMITTED, FAILED, UNKNOWN, EXPIRED }

object Ids {
    /** Backend job identifiers: letters, digits, underscore, hyphen; 1 to 64 characters. */
    val JOB_ID = Regex("^[A-Za-z0-9_-]{1,64}$")

    /**
     * Always use full-string matching. Note: a bare `$` also matches before a trailing newline,
     * so containsMatchIn() or find() would accept "job_1\n". matches() does not.
     */
    fun isValidJobId(value: String): Boolean = JOB_ID.matches(value)
}

/** A job leased to this device. toString is redacted: it must never print the OTP body or full number. */
class ClaimedJob(
    val jobId: String,
    val to: String,
    val body: String,
    val purpose: String,
    val expiresAtMs: Long,
) {
    override fun toString(): String =
        "ClaimedJob(jobId=$jobId, to=${Redact.phone(to)}, body=${Redact.TOKEN}, purpose=$purpose)"
}

/** Device credential. toString is redacted. */
class DeviceCredentials(val deviceId: String, val token: String) {
    override fun toString(): String = "DeviceCredentials(deviceId=$deviceId, token=${Redact.TOKEN})"
}

/** A job result that could not be reported yet. Contains no phone number and no OTP. */
data class PendingReport(
    val jobId: String,
    val status: ReportStatus,
    val reason: String?,
    val occurredAtMs: Long,
)
