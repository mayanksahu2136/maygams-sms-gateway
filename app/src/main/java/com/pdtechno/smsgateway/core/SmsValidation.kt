package com.pdtechno.smsgateway.core

object SmsValidation {
    private val E164 = Regex("^\\+[1-9][0-9]{7,14}$")

    /** Returns null when the request is acceptable, otherwise a short reason code. */
    fun validate(to: String, body: String): String? = when {
        !E164.matches(to) -> "INVALID_RECIPIENT"
        body.isBlank() -> "EMPTY_BODY"
        !SmsSegments.analyze(body).isSingleSegment -> "BODY_NOT_SINGLE_SEGMENT"
        else -> null
    }
}
