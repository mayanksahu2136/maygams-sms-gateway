package com.pdtechno.smsgateway.core

/**
 * Guard for the manual TEST SMS button. Completely separate from customer OTP jobs: its own state, its own limits,
 * and it never touches AttemptLog or the customer daily counter.
 */
data class TestSmsState(val lastSentAtMs: Long, val day: String, val countToday: Int) {
    fun serialize(): String = "$lastSentAtMs|$day|$countToday"

    companion object {
        val EMPTY = TestSmsState(0L, "", 0)

        /** Corrupted or missing state resets to EMPTY (the most permissive reading is never used for limits). */
        fun parse(raw: String?): TestSmsState {
            if (raw == null) return EMPTY
            val parts = raw.split("|")
            if (parts.size != 3) return EMPTY
            val last = parts[0].toLongOrNull() ?: return EMPTY
            val count = parts[2].toIntOrNull() ?: return EMPTY
            if (count < 0) return EMPTY
            return TestSmsState(last, parts[1], count)
        }
    }
}

sealed class TestSmsDecision {
    data class Allowed(val next: TestSmsState) : TestSmsDecision()
    data class Blocked(val reason: String, val retryInMs: Long) : TestSmsDecision()
}

object TestSmsPolicy {
    const val COOLDOWN_MS = 60_000L
    const val DAILY_LIMIT = 5

    /** Reserves one test SMS. The caller persists [TestSmsDecision.Allowed.next] atomically before sending. */
    fun reserve(nowMs: Long, today: String, state: TestSmsState): TestSmsDecision {
        val elapsed = nowMs - state.lastSentAtMs
        // A clock moving backwards (negative elapsed) does not extend the cooldown forever; the daily limit still applies.
        if (state.lastSentAtMs > 0 && elapsed in 0 until COOLDOWN_MS) {
            return TestSmsDecision.Blocked("COOLDOWN", COOLDOWN_MS - elapsed)
        }
        val count = if (state.day == today) state.countToday else 0
        if (count >= DAILY_LIMIT) return TestSmsDecision.Blocked("DAILY_LIMIT", 0L)
        return TestSmsDecision.Allowed(TestSmsState(nowMs, today, count + 1))
    }
}
