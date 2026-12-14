package com.pdtechno.smsgateway.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class BackendPolicyTest {
    @Test
    fun approvedBaseUrlIsAccepted() {
        assertNull(BackendPolicy.rejectionReason("https://pdtechno-backend.onrender.com/api/v1"))
    }

    @Test
    fun trailingSlashAndUpperCaseHostAreAccepted() {
        assertNull(BackendPolicy.rejectionReason("https://PDTechno-Backend.onrender.com/api/v1/"))
    }

    @Test
    fun plainHttpIsRejected() {
        assertEquals("NOT_HTTPS", BackendPolicy.rejectionReason("http://pdtechno-backend.onrender.com/api/v1"))
    }

    @Test
    fun otherHostIsRejected() {
        assertEquals("HOST_NOT_APPROVED", BackendPolicy.rejectionReason("https://evil.example.com/api/v1"))
    }

    @Test
    fun lookalikeSuffixHostIsRejected() {
        assertEquals(
            "HOST_NOT_APPROVED",
            BackendPolicy.rejectionReason("https://pdtechno-backend.onrender.com.evil.example/api/v1")
        )
    }

    @Test
    fun credentialsInUrlAreRejected() {
        assertEquals(
            "CREDENTIALS_IN_URL",
            BackendPolicy.rejectionReason("https://user:pass@pdtechno-backend.onrender.com/api/v1")
        )
    }

    @Test
    fun otherPortIsRejected() {
        assertEquals("PORT_NOT_APPROVED", BackendPolicy.rejectionReason("https://pdtechno-backend.onrender.com:8443/api/v1"))
    }

    @Test
    fun wrongPathIsRejected() {
        assertEquals("PATH_NOT_APPROVED", BackendPolicy.rejectionReason("https://pdtechno-backend.onrender.com/api/v2"))
        assertEquals(
            "PATH_NOT_APPROVED",
            BackendPolicy.rejectionReason("https://pdtechno-backend.onrender.com/api/v1/../v2")
        )
    }

    @Test
    fun queryStringIsRejected() {
        assertEquals("QUERY_NOT_ALLOWED", BackendPolicy.rejectionReason("https://pdtechno-backend.onrender.com/api/v1?x=1"))
    }

    @Test
    fun garbageIsRejected() {
        assertEquals("INVALID_URL", BackendPolicy.rejectionReason("https://exa mple.com"))
    }
}
