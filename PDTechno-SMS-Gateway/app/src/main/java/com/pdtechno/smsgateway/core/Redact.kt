package com.pdtechno.smsgateway.core

/** Helpers that keep secrets and personal data out of UI, logs and exceptions. */
object Redact {
    const val TOKEN = "<redacted>"

    /** Keeps the country prefix and last four digits only, e.g. +91******3210. */
    fun phone(number: String): String =
        if (number.length <= 7) "****"
        else number.take(3) + "*".repeat(number.length - 7) + number.takeLast(4)
}
