package com.maygam.smsgateway.diagnostics

import com.maygam.smsgateway.core.ApiException
import com.maygam.smsgateway.core.DiagnosticState
import com.maygam.smsgateway.core.UnauthorizedException
import org.junit.Assert.assertEquals
import org.junit.Test
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import javax.net.ssl.SSLException

class DiagnosticClassifierTest {

    private val offline = NetworkMonitor.ConnectivityState(false, false, false)
    private val localOnly = NetworkMonitor.ConnectivityState(true, false, false)
    private val online = NetworkMonitor.ConnectivityState(true, true, true)

    @Test
    fun classifiesNoNetworkWithoutConflatingBackend() {
        val (state, _) = DiagnosticClassifier.classifyFailure(offline, true, SocketTimeoutException())
        assertEquals(DiagnosticState.NO_NETWORK, state)
    }

    @Test
    fun classifiesLocalNetworkWithoutInternet() {
        val (state, _) = DiagnosticClassifier.classifyFailure(localOnly, true, null)
        assertEquals(DiagnosticState.NETWORK_AVAILABLE, state)
    }

    @Test
    fun distinguishesDnsFailureFromOfflineDevice() {
        val (state, _) = DiagnosticClassifier.classifyFailure(online, true, UnknownHostException("host"))
        assertEquals(DiagnosticState.DNS_FAILURE, state)
    }

    @Test
    fun classifiesTlsAndServerOutagesAsBackendUnreachable() {
        assertEquals(
            DiagnosticState.BACKEND_UNREACHABLE,
            DiagnosticClassifier.classifyFailure(online, true, SSLException("tls")).first,
        )
        assertEquals(
            DiagnosticState.BACKEND_UNREACHABLE,
            DiagnosticClassifier.classifyFailure(online, true, ApiException(503)).first,
        )
        assertEquals(
            DiagnosticState.BACKEND_UNREACHABLE,
            DiagnosticClassifier.classifyFailure(online, true, SocketTimeoutException()).first,
        )
    }

    @Test
    fun classifies401And403AsAuthFailed() {
        assertEquals(
            DiagnosticState.BACKEND_AUTH_FAILED,
            DiagnosticClassifier.classifyFailure(online, true, UnauthorizedException()).first,
        )
        assertEquals(
            DiagnosticState.BACKEND_AUTH_FAILED,
            DiagnosticClassifier.classifyFailure(online, true, ApiException(403)).first,
        )
    }

    @Test
    fun distinguishesUnregisteredVsConnected() {
        assertEquals(
            DiagnosticState.DEVICE_NOT_REGISTERED,
            DiagnosticClassifier.classifyFailure(online, false, null).first,
        )
        assertEquals(
            DiagnosticState.CONNECTED,
            DiagnosticClassifier.classifyFailure(online, true, null).first,
        )
    }
}
