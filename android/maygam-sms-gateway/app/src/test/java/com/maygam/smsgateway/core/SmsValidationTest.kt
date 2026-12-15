package com.maygam.smsgateway.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SmsValidationTest {
    private val to = "+919876543210"
    private val body = "Your Maygam verification code is 123456. It is valid for 5 minutes."

    @Test
    fun acceptsE164AndShortBody() {
        assertNull(SmsValidation.validate(to, body))
    }

    @Test
    fun acceptsMultipartSmsWithinLimit() {
        assertNull(SmsValidation.validate(to, "x".repeat(320))) // 3 GSM-7 parts
    }

    @Test
    fun rejectsNumberWithoutPlusPrefix() {
        assertEquals("INVALID_RECIPIENT", SmsValidation.validate("9876543210", body))
    }

    @Test
    fun rejectsLettersInNumber() {
        assertEquals("INVALID_RECIPIENT", SmsValidation.validate("+9198765abcde", body))
    }

    @Test
    fun rejectsBlankBody() {
        assertEquals("EMPTY_BODY", SmsValidation.validate(to, "   "))
    }

    @Test
    fun rejectsOverlongBodyExceedingMaxChars() {
        assertEquals("BODY_TOO_LONG", SmsValidation.validate(to, "x".repeat(1601)))
    }

    @Test
    fun rejectsMultipartUcs2ExceedingTenSegments() {
        // 680 UCS-2 chars = 11 parts (since 67 * 10 = 670), still < 1600 chars
        assertEquals("BODY_TOO_MANY_SEGMENTS", SmsValidation.validate(to, "✓".repeat(680)))
    }
}
