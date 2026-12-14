package com.pdtechno.smsgateway.core

import org.junit.Assert.assertFalse
import org.junit.Assert.assertEquals
import org.junit.Test

class RedactionTest {
    private val otp = "Your PDTechno verification code is 123456."
    private val number = "+919876543210"

    @Test
    fun claimedJobToStringHidesBodyAndFullNumber() {
        val text = ClaimedJob("job_1", number, otp, "OTP", 0L).toString()
        assertFalse(text.contains("123456"))
        assertFalse(text.contains("9876543210"))
        assertFalse(text.contains(number))
    }

    @Test
    fun credentialsToStringHidesToken() {
        val text = DeviceCredentials("dev_1", "super-secret-token").toString()
        assertFalse(text.contains("super-secret-token"))
        assertEquals(true, text.contains("dev_1"))
    }

    @Test
    fun phoneMaskKeepsOnlyPrefixAndLastFour() {
        assertEquals("+91******3210", Redact.phone(number))
    }
}
