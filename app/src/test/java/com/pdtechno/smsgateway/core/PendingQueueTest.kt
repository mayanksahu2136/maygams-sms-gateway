package com.pdtechno.smsgateway.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PendingQueueTest {
    private fun report(i: Int) = PendingReport("job_$i", ReportStatus.SUBMITTED, null, 1_000L + i)

    @Test
    fun roundTripPreservesItems() {
        val items = listOf(
            PendingReport("job_a1", ReportStatus.FAILED, "SMS_ERROR", 10L),
            PendingReport("job_b2", ReportStatus.UNKNOWN, null, 20L),
        )
        val decoded = PendingQueue.decode(PendingQueue.encode(items))
        assertEquals(items, decoded.items)
        assertEquals(0, decoded.corruptCount)
    }

    @Test
    fun emptyOrNullIsEmpty() {
        assertEquals(0, PendingQueue.decode(null).items.size)
        assertEquals(0, PendingQueue.decode("").items.size)
    }

    @Test
    fun wholeBlobCorruptionIsCountedNotThrown() {
        val decoded = PendingQueue.decode("[not json")
        assertEquals(0, decoded.items.size)
        assertEquals(1, decoded.corruptCount)
    }

    @Test
    fun badEntriesAreDroppedButGoodOnesSurvive() {
        val raw = """[
            {"jobId":"job_ok","status":"SUBMITTED","reason":null,"occurredAtMs":5},
            {"jobId":"bad id with spaces","status":"SUBMITTED","reason":null,"occurredAtMs":5},
            {"jobId":"job_status","status":"WHATEVER","reason":null,"occurredAtMs":5},
            {"jobId":"job_time","status":"FAILED","reason":"X","occurredAtMs":-1},
            "not an object"
        ]"""
        val decoded = PendingQueue.decode(raw)
        assertEquals(listOf("job_ok"), decoded.items.map { it.jobId })
        assertEquals(4, decoded.corruptCount)
    }

    @Test
    fun overlongReasonIsTruncated() {
        val raw = """[{"jobId":"job_r","status":"FAILED","reason":"${"r".repeat(200)}","occurredAtMs":5}]"""
        assertEquals(64, PendingQueue.decode(raw).items.single().reason!!.length)
    }

    @Test
    fun queueIsBoundedAndDropsOldestFirst() {
        var queue: List<PendingReport> = emptyList()
        var dropped = 0
        for (i in 0 until PendingQueue.MAX_ITEMS + 3) {
            val (next, d) = PendingQueue.append(queue, report(i))
            queue = next
            dropped += d
        }
        assertEquals(PendingQueue.MAX_ITEMS, queue.size)
        assertEquals(3, dropped)
        assertEquals("job_3", queue.first().jobId)
        assertTrue(queue.last().jobId == "job_${PendingQueue.MAX_ITEMS + 2}")
    }
}
