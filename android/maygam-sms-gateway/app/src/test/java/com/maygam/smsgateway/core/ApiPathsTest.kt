package com.maygam.smsgateway.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ApiPathsTest {
    private val malformed = listOf(
        "",
        "../../admin",
        "job/../x",
        "job/1",
        "job?x=1",
        "job%2F1",
        "job#frag",
        "job 1",
        "job\n",
        "job_1\n",
        "a".repeat(65),
        "јоб_1",          // Cyrillic look-alike
        "job_1\u0000",
        "http://evil.example/x",
        "%2e%2e",
    )

    @Test
    fun everyMalformedJobIdIsRejectedByValidator() {
        for (id in malformed) assertFalse("should reject '$id'", Ids.isValidJobId(id))
    }

    @Test
    fun wellFormedJobIdsAreAccepted() {
        assertTrue(Ids.isValidJobId("job_01J9ABC-xyz"))
        assertTrue(Ids.isValidJobId("a"))
        assertTrue(Ids.isValidJobId("a".repeat(64)))
    }

    @Test
    fun resultPathRefusesMalformedIds() {
        for (id in malformed) {
            val thrown = try { ApiPaths.resultPath(id); false } catch (e: IllegalArgumentException) { true }
            assertTrue("resultPath must refuse '$id'", thrown)
        }
    }

    @Test
    fun resultPathForValidIdIsFixed() {
        assertEquals("/sms-gateway/jobs/job_01J9/result", ApiPaths.resultPath("job_01J9"))
    }

    @Test
    fun safePathCheckRejectsTraversalAndForeignHosts() {
        assertTrue(ApiPaths.isSafePath("/sms-gateway/jobs/job_1/result"))
        assertTrue(ApiPaths.isSafePath("/sms-gateway/pairing-sessions"))
        assertTrue(ApiPaths.isSafePath("/health"))
        assertTrue(ApiPaths.isSafePath("/ready"))
        assertEquals("/sms-gateway/pairing-sessions/sess_1/complete", ApiPaths.pairingCompletePath("sess_1"))
        assertEquals("/sms-gateway/pairing-sessions/sess_1/cancel", ApiPaths.pairingCancelPath("sess_1"))
        assertFalse(ApiPaths.isSafePath("/other/path"))
        assertFalse(ApiPaths.isSafePath("/sms-gateway/../admin"))
        assertFalse(ApiPaths.isSafePath("/sms-gateway/jobs/x?y=1"))
        assertFalse(ApiPaths.isSafePath("//evil.example/sms-gateway/x"))
    }
}
