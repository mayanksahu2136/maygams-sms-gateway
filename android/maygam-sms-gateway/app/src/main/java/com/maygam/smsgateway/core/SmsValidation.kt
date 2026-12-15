package com.maygam.smsgateway.core

object SmsValidation {
    private val E164 = Regex("^\\+[1-9][0-9]{7,14}$")
    const val MAX_BODY_CHARS = 1600
    const val MAX_SEGMENTS = 10

    /** Returns null when the request is acceptable (single or multi-part up to 10 segments), otherwise a short reason code. */
    fun validate(to: String, body: String): String? {
        if (!E164.matches(to)) return "INVALID_RECIPIENT"
        if (body.isBlank()) return "EMPTY_BODY"
        if (body.length > MAX_BODY_CHARS) return "BODY_TOO_LONG"
        val analysis = SmsSegments.analyze(body)
        if (analysis.segments > MAX_SEGMENTS) return "BODY_TOO_MANY_SEGMENTS"
        return null
    }
}
