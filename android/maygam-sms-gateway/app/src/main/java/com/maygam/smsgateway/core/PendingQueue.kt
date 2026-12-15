package com.maygam.smsgateway.core

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/**
 * Local queue of job results that could not be reported. Bounded, and tolerant of corrupted entries:
 * a bad entry is dropped and counted, the rest of the queue survives.
 */
object PendingQueue {
    const val MAX_ITEMS = 500
    private const val MAX_REASON_LENGTH = 64

    data class Decoded(val items: List<PendingReport>, val corruptCount: Int)

    fun encode(items: List<PendingReport>): String {
        val arr = JSONArray()
        items.forEach { p ->
            val obj = JSONObject()
                .put("jobId", p.jobId)
                .put("status", p.status.name)
                .put("reason", p.reason ?: JSONObject.NULL)
                .put("occurredAtMs", p.occurredAtMs)
            if (p.simSlotUsed != null) {
                obj.put("simSlotUsed", p.simSlotUsed)
            }
            arr.put(obj)
        }
        return arr.toString()
    }

    fun decode(raw: String?): Decoded {
        if (raw.isNullOrBlank()) return Decoded(emptyList(), 0)
        val arr = try {
            JSONArray(raw)
        } catch (e: JSONException) {
            return Decoded(emptyList(), 1) // whole blob unreadable
        }
        val items = mutableListOf<PendingReport>()
        var corrupt = 0
        for (i in 0 until arr.length()) {
            val parsed = try {
                parseItem(arr.getJSONObject(i))
            } catch (e: JSONException) {
                null
            }
            if (parsed == null) corrupt++ else items += parsed
        }
        return Decoded(items, corrupt)
    }

    /** Appends [item]. When the queue is full the OLDEST entries are dropped. Returns the new queue and drop count. */
    fun append(queue: List<PendingReport>, item: PendingReport): Pair<List<PendingReport>, Int> {
        val next = queue + item
        val dropped = maxOf(0, next.size - MAX_ITEMS)
        return next.drop(dropped) to dropped
    }

    private fun parseItem(o: JSONObject): PendingReport? {
        val jobId = o.optString("jobId")
        if (!Ids.JOB_ID.matches(jobId)) return null
        val status = runCatching { ReportStatus.valueOf(o.optString("status")) }.getOrNull() ?: return null
        val reason = if (o.isNull("reason")) null else o.optString("reason").take(MAX_REASON_LENGTH).ifEmpty { null }
        val occurredAt = o.optLong("occurredAtMs", -1L)
        if (occurredAt < 0) return null
        val simSlot = if (o.has("simSlotUsed") && !o.isNull("simSlotUsed")) o.optInt("simSlotUsed") else null
        return PendingReport(jobId, status, reason, occurredAt, simSlot)
    }
}
