package com.pdtechno.smsgateway.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ErrorsTest {
    @Test
    fun serverErrorsAndRateLimitAreRetryable() {
        assertTrue(HttpRetryPolicy.isRetryable(500))
        assertTrue(HttpRetryPolicy.isRetryable(503))
        assertTrue(HttpRetryPolicy.isRetryable(429))
        assertTrue(HttpRetryPolicy.isRetryable(408))
    }

    @Test
    fun clientErrorsAreNotRetryable() {
        assertFalse(HttpRetryPolicy.isRetryable(400))
        assertFalse(HttpRetryPolicy.isRetryable(404))
        assertFalse(HttpRetryPolicy.isRetryable(409))
        assertFalse(HttpRetryPolicy.isRetryable(422))
    }

    @Test
    fun retryAfterIsCapped() {
        assertEquals(900L, HttpRetryPolicy.cappedRetryAfter(86_400L))
        assertEquals(1L, HttpRetryPolicy.cappedRetryAfter(0L))
        assertEquals(null, HttpRetryPolicy.cappedRetryAfter(null))
    }

    @Test
    fun apiExceptionExposesRetryability() {
        assertTrue(ApiException(503).isRetryable)
        assertFalse(ApiException(404).isRetryable)
    }
}
