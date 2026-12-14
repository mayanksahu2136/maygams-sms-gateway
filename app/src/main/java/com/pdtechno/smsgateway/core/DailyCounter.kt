package com.pdtechno.smsgateway.core

/** Counts SMS handed to the carrier on one calendar day (yyyy-MM-dd). */
data class DailyCounter(val day: String, val count: Int) {

    fun countFor(today: String): Int = if (day == today) count else 0

    fun incremented(today: String): DailyCounter = DailyCounter(today, countFor(today) + 1)

    fun serialize(): String = "$day|$count"

    companion object {
        fun parse(raw: String?): DailyCounter {
            if (raw == null) return DailyCounter("", 0)
            val parts = raw.split("|")
            if (parts.size != 2) return DailyCounter("", 0)
            val count = parts[1].toIntOrNull()?.takeIf { it >= 0 } ?: 0
            return DailyCounter(parts[0], count)
        }
    }
}
