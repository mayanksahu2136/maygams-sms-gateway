package com.maygam.smsgateway.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BackendPolicyTest {
    private val configuredBase = "https://sms-gateway.example.com/api/v1"

    @Test
    fun unconfiguredBackendUrlIsExplicitlyRejected() {
        assertEquals("BACKEND_NOT_CONFIGURED", BackendPolicy.configurationError(""))
        assertEquals("BACKEND_NOT_CONFIGURED", BackendPolicy.configurationError("   "))
        assertFalse(BackendPolicy.isApproved(configuredBase, ""))
        assertNull(BackendPolicy.extractHost(""))
    }

    @Test
    fun configuredBaseUrlIsAcceptedAndHostExtracted() {
        assertNull(BackendPolicy.configurationError(configuredBase))
        assertEquals("sms-gateway.example.com", BackendPolicy.extractHost(configuredBase))
        assertTrue(BackendPolicy.isApproved(configuredBase, configuredBase))
    }

    @Test
    fun trailingSlashAndUpperCaseHostAreAccepted() {
        assertNull(
            BackendPolicy.rejectionReason(
                "https://SMS-Gateway.Example.com/api/v1/",
                configuredBase,
            )
        )
    }

    @Test
    fun plainHttpIsRejected() {
        assertEquals(
            "NOT_HTTPS",
            BackendPolicy.rejectionReason("http://sms-gateway.example.com/api/v1", configuredBase),
        )
    }

    @Test
    fun otherHostIsRejected() {
        assertEquals(
            "HOST_NOT_APPROVED",
            BackendPolicy.rejectionReason("https://evil.example.com/api/v1", configuredBase),
        )
    }

    @Test
    fun lookalikeSuffixHostIsRejected() {
        assertEquals(
            "HOST_NOT_APPROVED",
            BackendPolicy.rejectionReason(
                "https://sms-gateway.example.com.evil.example/api/v1",
                configuredBase,
            ),
        )
    }

    @Test
    fun credentialsInUrlAreRejected() {
        assertEquals(
            "CREDENTIALS_IN_URL",
            BackendPolicy.rejectionReason(
                "https://user:pass@sms-gateway.example.com/api/v1",
                configuredBase,
            ),
        )
    }

    @Test
    fun otherPortIsRejected() {
        assertEquals(
            "PORT_NOT_APPROVED",
            BackendPolicy.rejectionReason(
                "https://sms-gateway.example.com:8443/api/v1",
                configuredBase,
            ),
        )
    }

    @Test
    fun wrongPathIsRejected() {
        assertEquals(
            "PATH_NOT_APPROVED",
            BackendPolicy.rejectionReason("https://sms-gateway.example.com/api/v2", configuredBase),
        )
        assertEquals(
            "PATH_NOT_APPROVED",
            BackendPolicy.rejectionReason("https://sms-gateway.example.com/api/v1/../v2", configuredBase),
        )
    }

    @Test
    fun queryStringIsRejected() {
        assertEquals(
            "QUERY_NOT_ALLOWED",
            BackendPolicy.rejectionReason("https://sms-gateway.example.com/api/v1?x=1", configuredBase),
        )
    }

    @Test
    fun garbageIsRejected() {
        assertEquals("INVALID_URL", BackendPolicy.rejectionReason("https://exa mple.com", configuredBase))
    }
}
