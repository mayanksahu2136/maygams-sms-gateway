package com.pdtechno.smsgateway.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SmsValidationTest {
    private val to = "+919876543210"
    private val body = "Your PDTechno verification code is 123456. It is valid for 5 minutes."

    @Test
    fun acceptsE164AndShortBody() {
        assertNull(SmsValidation.validate(to, body))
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
    fun rejectsBodySpanningMultipleSegments() {
        assertEquals("BODY_NOT_SINGLE_SEGMENT", SmsValidation.validate(to, "x".repeat(161)))
    }
}
