package com.pdtechno.smsgateway.core

/** Exponential backoff for backend reconnection: 5 s, 10 s, 20 s ... capped at 5 minutes. */
object Backoff {
    const val BASE_MS = 5_000L
    const val MAX_MS = 5 * 60_000L

    fun delayMs(failures: Int, baseMs: Long = BASE_MS, maxMs: Long = MAX_MS): Long {
        if (failures <= 0) return baseMs
        val shift = minOf(failures - 1, 20)
        return minOf(maxMs, baseMs shl shift)
    }
}
