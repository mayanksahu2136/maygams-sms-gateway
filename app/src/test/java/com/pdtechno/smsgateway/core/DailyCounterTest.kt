package com.pdtechno.smsgateway.core

import org.junit.Assert.assertEquals
import org.junit.Test

class DailyCounterTest {
    @Test
    fun parseMissingOrGarbageStartsAtZero() {
        assertEquals(0, DailyCounter.parse(null).count)
        assertEquals(0, DailyCounter.parse("garbage").count)
        assertEquals(0, DailyCounter.parse("2026-12-14|-5").count)
    }

    @Test
    fun incrementCountsSameDay() {
        assertEquals(3, DailyCounter("2026-12-14", 2).incremented("2026-12-14").count)
    }

    @Test
    fun incrementResetsOnNewDay() {
        val next = DailyCounter("2026-12-13", 50).incremented("2026-12-14")
        assertEquals(1, next.count)
        assertEquals("2026-12-14", next.day)
    }

    @Test
    fun serializationRoundTrips() {
        val original = DailyCounter("2026-12-14", 7)
        assertEquals(original, DailyCounter.parse(original.serialize()))
    }
}
