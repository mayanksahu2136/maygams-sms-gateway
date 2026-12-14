package com.pdtechno.smsgateway.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LoopPolicyTest {
    @Test
    fun unexpectedBackoffIsBounded() {
        for (n in listOf(1, 5, 20, 1_000, Int.MAX_VALUE)) {
            assertTrue(LoopPolicy.unexpectedBackoffMs(n) <= Backoff.MAX_MS)
            assertTrue(LoopPolicy.unexpectedBackoffMs(n) >= Backoff.BASE_MS)
        }
    }

    @Test
    fun stopsAfterConfiguredConsecutiveFailures() {
        assertFalse(LoopPolicy.shouldStop(LoopPolicy.MAX_UNEXPECTED_BEFORE_STOP - 1))
        assertTrue(LoopPolicy.shouldStop(LoopPolicy.MAX_UNEXPECTED_BEFORE_STOP))
    }

    @Test
    fun firstFailureUsesBaseDelay() {
        assertEquals(Backoff.BASE_MS, LoopPolicy.unexpectedBackoffMs(1))
    }
}
