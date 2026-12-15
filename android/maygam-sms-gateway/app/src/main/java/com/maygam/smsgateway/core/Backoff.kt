package com.maygam.smsgateway.core

import kotlin.random.Random

/** Exponential backoff for backend reconnection with optional bounded jitter: 5 s, 10 s, 20 s ... capped at 5 minutes. */
object Backoff {
    const val BASE_MS = 5_000L
    const val MAX_MS = 5 * 60_000L

    fun delayMs(failures: Int, baseMs: Long = BASE_MS, maxMs: Long = MAX_MS): Long {
        if (failures <= 0) return baseMs
        val shift = minOf(failures - 1, 20)
        return minOf(maxMs, baseMs shl shift)
    }

    /** Adds up to +25% positive jitter to avoid synchronized reconnect spikes across devices. */
    fun delayWithJitterMs(
        failures: Int,
        baseMs: Long = BASE_MS,
        maxMs: Long = MAX_MS,
        jitterRatio: Double = Random.nextDouble(0.0, 0.25),
    ): Long {
        val base = delayMs(failures, baseMs, maxMs)
        val clamped = jitterRatio.coerceIn(0.0, 0.25)
        val extra = (base * clamped).toLong()
        return minOf(maxMs, base + extra)
    }
}
