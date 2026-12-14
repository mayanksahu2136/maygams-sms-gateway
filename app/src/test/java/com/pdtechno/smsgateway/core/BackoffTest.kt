package com.pdtechno.smsgateway.core

import org.junit.Assert.assertEquals
import org.junit.Test

class BackoffTest {
    @Test
    fun zeroOrFirstFailureUsesBase() {
        assertEquals(Backoff.BASE_MS, Backoff.delayMs(0))
        assertEquals(Backoff.BASE_MS, Backoff.delayMs(1))
    }

    @Test
    fun delayDoublesEachFailure() {
        assertEquals(10_000L, Backoff.delayMs(2))
        assertEquals(20_000L, Backoff.delayMs(3))
    }

    @Test
    fun delayIsCappedAtMaximum() {
        assertEquals(Backoff.MAX_MS, Backoff.delayMs(50))
        assertEquals(Backoff.MAX_MS, Backoff.delayMs(Int.MAX_VALUE))
    }
}
