package com.maygam.smsgateway.core

import java.io.IOException

/** Backend URL has not been configured via Gradle MAYGAM_BACKEND_URL for this build. */
class BackendNotConfiguredException : IOException("Backend not configured")

/** Backend rejected the device credential (revoked, unknown, or wrong token). Fatal for the session. */
class UnauthorizedException : IOException("Device is not authorized")

/** Backend reports the job is in a state that does not allow this transition (for example it was re-leased). */
class ConflictException : IOException("Backend reports a conflicting job state")

class MalformedResponseException : IOException("Backend response could not be read")

class ApiException(val code: Int, val retryAfterSec: Long? = null) : IOException("Backend returned HTTP $code") {
    val isRetryable: Boolean get() = HttpRetryPolicy.isRetryable(code)
}

object HttpRetryPolicy {
    /** Retry on timeouts, rate limiting and server errors. Never retry other 4xx responses. */
    fun isRetryable(code: Int): Boolean = code == 408 || code == 429 || code in 500..599

    /** Caps Retry-After so a broken server cannot stall the gateway for hours. */
    fun cappedRetryAfter(seconds: Long?): Long? = seconds?.coerceIn(1L, 900L)
}
