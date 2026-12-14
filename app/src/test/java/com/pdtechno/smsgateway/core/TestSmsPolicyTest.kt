package com.pdtechno.smsgateway.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class TestSmsPolicyTest {
    private val today = "2026-12-14"

    @Test
    fun firstTestSmsIsAllowed() {
        val d = TestSmsPolicy.reserve(10_000L, today, TestSmsState.EMPTY)
        assertEquals(TestSmsDecision.Allowed(TestSmsState(10_000L, today, 1)), d)
    }

    @Test
    fun rapidRepeatTapIsBlockedByCooldown() {
        val first = TestSmsState(10_000L, today, 1)
        val d = TestSmsPolicy.reserve(10_500L, today, first)
        assertEquals(TestSmsDecision.Blocked("COOLDOWN", TestSmsPolicy.COOLDOWN_MS - 500L), d)
    }

    @Test
    fun allowedAgainAfterCooldown() {
        val first = TestSmsState(10_000L, today, 1)
        assertTrue(TestSmsPolicy.reserve(10_000L + TestSmsPolicy.COOLDOWN_MS, today, first) is TestSmsDecision.Allowed)
    }

    @Test
    fun dailyLimitBlocksAfterFiveSends() {
        val state = TestSmsState(10_000L, today, TestSmsPolicy.DAILY_LIMIT)
        assertEquals(
            TestSmsDecision.Blocked("DAILY_LIMIT", 0L),
            TestSmsPolicy.reserve(10_000L + 10 * TestSmsPolicy.COOLDOWN_MS, today, state),
        )
    }

    @Test
    fun dailyCountResetsOnNewDay() {
        val state = TestSmsState(10_000L, "2026-12-13", TestSmsPolicy.DAILY_LIMIT)
        assertEquals(
            TestSmsDecision.Allowed(TestSmsState(10_000L + 10 * TestSmsPolicy.COOLDOWN_MS, today, 1)),
            TestSmsPolicy.reserve(10_000L + 10 * TestSmsPolicy.COOLDOWN_MS, today, state),
        )
    }

    @Test
    fun clockMovingBackwardsDoesNotBlockForever() {
        val state = TestSmsState(10_000_000L, today, 1)
        assertTrue(TestSmsPolicy.reserve(5_000L, today, state) is TestSmsDecision.Allowed)
    }

    @Test
    fun corruptStateResetsToEmpty() {
        assertEquals(TestSmsState.EMPTY, TestSmsState.parse("garbage"))
        assertEquals(TestSmsState.EMPTY, TestSmsState.parse("1|2"))
        assertEquals(TestSmsState.EMPTY, TestSmsState.parse("x|y|z"))
        assertEquals(TestSmsState.EMPTY, TestSmsState.parse("1|$today|-4"))
        assertEquals(TestSmsState.EMPTY, TestSmsState.parse(null))
    }

    @Test
    fun stateRoundTrips() {
        val s = TestSmsState(123L, today, 3)
        assertEquals(s, TestSmsState.parse(s.serialize()))
    }
}
