package com.pdtechno.smsgateway.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.coroutines.Continuation
import kotlin.coroutines.EmptyCoroutineContext
import kotlin.coroutines.startCoroutine

/** Runs a suspend block to completion. Valid because the fake store never actually suspends. */
fun <T> runSuspend(block: suspend () -> T): T {
    var result: Result<T>? = null
    block.startCoroutine(Continuation(EmptyCoroutineContext) { result = it })
    return result!!.getOrThrow()
}

/** In-memory store with the same contract as the DataStore one: all-or-nothing, and failing leaves state unchanged. */
class FakeAttemptStore(initial: AttemptState = AttemptState(null, null), private val failNextCommit: Boolean = false) : AttemptStore {
    var state: AttemptState = initial
        private set
    var commits = 0
    private var failures = if (failNextCommit) 1 else 0

    override suspend fun transact(transform: (AttemptState) -> AttemptState): AttemptState {
        val next = transform(state)
        if (failures > 0) {
            failures--
            throw java.io.IOException("simulated disk failure")
        }
        state = next
        commits++
        return next
    }
}

class AttemptRecorderTest {
    private val today = "2026-12-14"
    private val now = 1_000L
    private val expires = 5_000L

    private fun record(store: AttemptStore, jobId: String = "job_1", limit: Int = 50, nowMs: Long = now) =
        runSuspend {
            AttemptRecorder.record(store, jobId, nowMs, expires, today, limit)
        }

    @Test
    fun recordsAttemptAndCounterInOneCommit() {
        val store = FakeAttemptStore()
        assertEquals(RecordResult.Recorded, record(store))
        assertEquals(1, store.commits)
        assertTrue(AttemptLog.decode(store.state.attemptedRaw).contains("job_1"))
        assertEquals(1, DailyCounter.parse(store.state.dailyRaw).countFor(today))
    }

    @Test
    fun failedCommitLeavesBothValuesUnchanged() {
        val store = FakeAttemptStore(failNextCommit = true)
        val thrown = try {
            record(store); false
        } catch (e: java.io.IOException) {
            true
        }
        assertTrue("persistence failure must surface as an exception so the SMS is not sent", thrown)
        assertEquals(AttemptState(null, null), store.state)
    }

    @Test
    fun secondRecordOfSameJobIsRefusedAsUnknownAndCounterNotIncremented() {
        val store = FakeAttemptStore()
        record(store)
        val before = store.state
        val result = record(store)
        assertEquals(RecordResult.Refused(ReportStatus.UNKNOWN, "PREVIOUS_ATTEMPT_RECORDED"), result)
        assertEquals(before, store.state)
    }

    @Test
    fun dailyLimitRefusesWithoutWriting() {
        val store = FakeAttemptStore(AttemptState(null, "$today|2"))
        val result = record(store, limit = 2)
        assertEquals(RecordResult.Refused(ReportStatus.FAILED, "DAILY_LIMIT"), result)
        assertEquals(AttemptState(null, "$today|2"), store.state)
    }

    @Test
    fun expiryIsCheckedInsideTheTransaction() {
        val store = FakeAttemptStore()
        val result = record(store, nowMs = expires)
        assertEquals(RecordResult.Refused(ReportStatus.FAILED, "EXPIRED_BEFORE_SEND"), result)
        assertEquals(AttemptState(null, null), store.state)
    }

    @Test
    fun counterRollsOverOnNewDay() {
        val store = FakeAttemptStore(AttemptState(null, "2026-12-13|50"))
        assertEquals(RecordResult.Recorded, record(store, limit = 50))
        assertEquals(1, DailyCounter.parse(store.state.dailyRaw).countFor(today))
    }
}
