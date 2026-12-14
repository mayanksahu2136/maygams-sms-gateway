package com.pdtechno.smsgateway.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SmsSegmentsTest {
    @Test
    fun typicalOtpIsGsm7AndOneSegment() {
        val body = "Your PDTechno verification code is 123456. It is valid for 5 minutes. Do not share this code with anyone."
        val a = SmsSegments.analyze(body)
        assertEquals(SmsSegments.Encoding.GSM7, a.encoding)
        assertTrue(a.isSingleSegment)
    }

    @Test
    fun exactly160GsmCharactersIsOneSegment() {
        assertTrue(SmsSegments.analyze("a".repeat(160)).isSingleSegment)
    }

    @Test
    fun gsm161CharactersIsTwoSegments() {
        val a = SmsSegments.analyze("a".repeat(161))
        assertFalse(a.isSingleSegment)
        assertEquals(2, a.segments)
    }

    @Test
    fun extensionCharactersCountAsTwoSeptets() {
        assertTrue(SmsSegments.analyze("^".repeat(80)).isSingleSegment)   // 160 septets
        assertFalse(SmsSegments.analyze("^".repeat(81)).isSingleSegment)  // 162 septets
    }

    @Test
    fun euroSignCountsAsExtension() {
        assertEquals(2, SmsSegments.analyze("€").units)
    }

    @Test
    fun nonGsmCharacterSwitchesToUcs2WithSeventyUnitLimit() {
        val ok = SmsSegments.analyze("✓".repeat(70))
        assertEquals(SmsSegments.Encoding.UCS2, ok.encoding)
        assertTrue(ok.isSingleSegment)
        assertFalse(SmsSegments.analyze("✓".repeat(71)).isSingleSegment)
    }

    @Test
    fun hindiTextIsUcs2() {
        assertEquals(SmsSegments.Encoding.UCS2, SmsSegments.analyze("आपका कोड 123456 है").encoding)
    }

    @Test
    fun germanAndSpanishLettersInGsmTableStayGsm7() {
        assertEquals(SmsSegments.Encoding.GSM7, SmsSegments.analyze("Cuenta: ñ ü ß").encoding)
    }

    @Test
    fun acuteOIsNotInGsmTableSoForcesUcs2() {
        // 'ó' is not part of GSM 03.38, so the whole message is sent as UCS-2.
        assertEquals(SmsSegments.Encoding.UCS2, SmsSegments.analyze("Código").encoding)
    }
}
