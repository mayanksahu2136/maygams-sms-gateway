package com.pdtechno.smsgateway.core

/**
 * Job ids this device has handed to SmsManager (written BEFORE the call). If the backend ever re-leases one of them,
 * the device refuses to send it again. Bounded; corrupted lines are ignored.
 */
object AttemptLog {
    const val MAX = 500

    fun decode(raw: String?): List<String> {
        if (raw.isNullOrBlank()) return emptyList()
        return raw.lines().map { it.trim() }.filter { Ids.JOB_ID.matches(it) }.distinct()
    }

    fun encode(ids: List<String>): String = ids.joinToString("\n")

    fun add(ids: List<String>, jobId: String): List<String> = (ids.filter { it != jobId } + jobId).takeLast(MAX)
}
