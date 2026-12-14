package com.pdtechno.smsgateway.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AttemptLogTest {
    @Test
    fun recordedAttemptsSurviveRoundTrip() {
        val ids = AttemptLog.add(AttemptLog.add(emptyList(), "job_1"), "job_2")
        assertEquals(listOf("job_1", "job_2"), AttemptLog.decode(AttemptLog.encode(ids)))
    }

    @Test
    fun corruptLinesAreIgnored() {
        assertEquals(listOf("job_ok"), AttemptLog.decode("job_ok\n\n../../etc\n   \n"))
    }

    @Test
    fun logIsBounded() {
        var ids: List<String> = emptyList()
        for (i in 0 until AttemptLog.MAX + 10) ids = AttemptLog.add(ids, "job_$i")
        assertEquals(AttemptLog.MAX, ids.size)
        assertTrue(ids.contains("job_${AttemptLog.MAX + 9}"))
        assertTrue(!ids.contains("job_0"))
    }

    @Test
    fun addingSameIdTwiceKeepsOneEntry() {
        assertEquals(listOf("job_1"), AttemptLog.add(AttemptLog.add(emptyList(), "job_1"), "job_1"))
    }
}
