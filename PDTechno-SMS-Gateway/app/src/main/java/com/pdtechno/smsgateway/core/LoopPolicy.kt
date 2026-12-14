package com.pdtechno.smsgateway.core

/** Policy for the gateway polling loop when an unexpected (non-network) exception occurs. */
object LoopPolicy {
    /** After this many consecutive unexpected exceptions the gateway stops and says so. */
    const val MAX_UNEXPECTED_BEFORE_STOP = 10

    /** Bounded: never longer than [Backoff.MAX_MS] (5 minutes). */
    fun unexpectedBackoffMs(consecutiveFailures: Int): Long = Backoff.delayMs(consecutiveFailures)

    fun shouldStop(consecutiveFailures: Int): Boolean = consecutiveFailures >= MAX_UNEXPECTED_BEFORE_STOP
}
