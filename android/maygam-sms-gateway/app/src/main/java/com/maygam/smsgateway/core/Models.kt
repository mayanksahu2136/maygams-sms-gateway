package com.maygam.smsgateway.core

/** Status values the device may report to the backend. Mirrors API_CONTRACT.md. */
enum class ReportStatus {
    SENDING,
    SENT_TO_MODEM,
    SUBMITTED,
    DELIVERED,
    FAILED,
    UNKNOWN,
    EXPIRED
}

/** Explicit network & backend diagnostic states separating local connectivity from backend health. */
enum class DiagnosticState {
    NO_NETWORK,
    NETWORK_AVAILABLE,
    INTERNET_UNVALIDATED,
    INTERNET_AVAILABLE,
    DNS_FAILURE,
    BACKEND_UNREACHABLE,
    BACKEND_AUTH_FAILED,
    DEVICE_NOT_REGISTERED,
    CONNECTED,
    RECONNECTING
}

data class DiagnosticSnapshot(
    val state: DiagnosticState = DiagnosticState.DEVICE_NOT_REGISTERED,
    val internetAvailable: Boolean = false,
    val internetValidated: Boolean = false,
    val backendHealthy: Boolean? = null,
    val apiAuthenticated: Boolean? = null,
    val deviceRegistered: Boolean = false,
    val lastHeartbeatAtMs: Long? = null,
    val lastSyncAtMs: Long? = null,
    val lastError: String? = null,
    val checkedAtMs: Long? = null,
    val latencyMs: Long? = null,
)

object Ids {
    /** Backend identifiers: letters, digits, underscore, hyphen; 1 to 64 characters. */
    val JOB_ID = Regex("^[A-Za-z0-9_-]{1,64}$")

    fun isValidJobId(value: String): Boolean = JOB_ID.matches(value)
}

/** A job leased to this device. toString is redacted: it must never print the OTP body or full number. */
class ClaimedJob(
    val jobId: String,
    val to: String,
    val body: String,
    val purpose: String,
    val expiresAtMs: Long,
    val segmentCount: Int = 1,
) {
    override fun toString(): String =
        "ClaimedJob(jobId=$jobId, to=${Redact.phone(to)}, body=${Redact.TOKEN}, purpose=$purpose, segments=$segmentCount)"
}

/** Device credential. toString is redacted. */
class DeviceCredentials(val deviceId: String, val token: String) {
    override fun toString(): String = "DeviceCredentials(deviceId=$deviceId, token=${Redact.TOKEN})"
}

/** Direct Connect pairing session started by the Android app. toString redacts secret. */
class PairingSessionInfo(
    val sessionId: String,
    val pairingCode: String,
    val sessionSecret: String,
    val expiresAtMs: Long,
    val pollIntervalSeconds: Int = 3,
    val qrPayload: String,
) {
    override fun toString(): String =
        "PairingSessionInfo(sessionId=$sessionId, pairingCode=$pairingCode, sessionSecret=${Redact.TOKEN})"
}

data class PairingCompleteResult(
    val approved: Boolean,
    val status: String,
    val credentials: DeviceCredentials? = null,
)

/** A job result that could not be reported yet. Contains no phone number and no OTP. */
data class PendingReport(
    val jobId: String,
    val status: ReportStatus,
    val reason: String?,
    val occurredAtMs: Long,
    val simSlotUsed: Int? = null,
)
