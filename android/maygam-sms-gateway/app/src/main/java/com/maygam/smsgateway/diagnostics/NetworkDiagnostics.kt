package com.maygam.smsgateway.diagnostics

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import com.maygam.smsgateway.api.GatewayApi
import com.maygam.smsgateway.core.ApiException
import com.maygam.smsgateway.core.BackendNotConfiguredException
import com.maygam.smsgateway.core.DiagnosticSnapshot
import com.maygam.smsgateway.core.DiagnosticState
import com.maygam.smsgateway.core.UnauthorizedException
import com.maygam.smsgateway.data.CredentialStore
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import javax.net.ssl.SSLException

/**
 * Separates device network / internet validation from Maygam backend reachability and authentication.
 * A phone with working internet must not claim NO_NETWORK just because the backend returned HTTP 503 or timed out.
 */
class NetworkMonitor(context: Context) {

    private val connectivity = context.applicationContext.getSystemService(ConnectivityManager::class.java)
    private val _status = MutableStateFlow(readConnectivityState())
    val status: StateFlow<ConnectivityState> = _status.asStateFlow()

    data class ConnectivityState(
        val networkAvailable: Boolean = false,
        val internetAvailable: Boolean = false,
        val internetValidated: Boolean = false,
    )

    private val callback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = refresh()
        override fun onLost(network: Network) = refresh()
        override fun onCapabilitiesChanged(network: Network, networkCapabilities: NetworkCapabilities) = refresh()
    }

    init {
        runCatching { connectivity?.registerDefaultNetworkCallback(callback) }
    }

    fun refresh() {
        _status.value = readConnectivityState()
    }

    fun readConnectivityState(): ConnectivityState {
        val network = connectivity?.activeNetwork ?: return ConnectivityState()
        val caps = connectivity.getNetworkCapabilities(network) ?: return ConnectivityState()
        val hasTransport = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        val validated = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
        return ConnectivityState(
            networkAvailable = true,
            internetAvailable = hasTransport,
            internetValidated = hasTransport && validated,
        )
    }

    fun baseDiagnosticState(c: ConnectivityState = readConnectivityState()): DiagnosticState = when {
        !c.networkAvailable -> DiagnosticState.NO_NETWORK
        !c.internetAvailable -> DiagnosticState.NETWORK_AVAILABLE
        !c.internetValidated -> DiagnosticState.INTERNET_UNVALIDATED
        else -> DiagnosticState.INTERNET_AVAILABLE
    }
}

object DiagnosticClassifier {
    fun classifyFailure(
        connectivityState: NetworkMonitor.ConnectivityState,
        deviceRegistered: Boolean,
        error: Throwable?,
    ): Pair<DiagnosticState, String?> {
        if (!connectivityState.networkAvailable) {
            return DiagnosticState.NO_NETWORK to "No active Wi-Fi or cellular data network"
        }
        if (!connectivityState.internetAvailable) {
            return DiagnosticState.NETWORK_AVAILABLE to "Connected to local network without internet route"
        }
        if (error == null) {
            return if (!deviceRegistered) {
                DiagnosticState.DEVICE_NOT_REGISTERED to "Internet & backend healthy, device not paired"
            } else {
                DiagnosticState.CONNECTED to null
            }
        }
        return when (error) {
            is BackendNotConfiguredException -> DiagnosticState.DEVICE_NOT_REGISTERED to "Backend not configured"
            is UnauthorizedException -> DiagnosticState.BACKEND_AUTH_FAILED to "Device credential rejected or revoked (HTTP 401/403)"
            is UnknownHostException -> DiagnosticState.DNS_FAILURE to "DNS resolution failed for backend host"
            is SSLException -> DiagnosticState.BACKEND_UNREACHABLE to "TLS handshake failed (${error.javaClass.simpleName})"
            is SocketTimeoutException -> DiagnosticState.BACKEND_UNREACHABLE to "Connection timed out contacting Maygam backend"
            is ApiException -> {
                if (error.code == 401 || error.code == 403) {
                    DiagnosticState.BACKEND_AUTH_FAILED to "Backend returned HTTP ${error.code}"
                } else {
                    DiagnosticState.BACKEND_UNREACHABLE to "Backend returned HTTP ${error.code}"
                }
            }
            else -> DiagnosticState.BACKEND_UNREACHABLE to "${error.javaClass.simpleName}: ${error.message ?: "Unreachable"}"
        }
    }
}

class DiagnosticsRunner(
    private val networkMonitor: NetworkMonitor,
    private val credentialStore: CredentialStore,
    private val api: GatewayApi,
) {
    private val _snapshot = MutableStateFlow(DiagnosticSnapshot())
    val snapshot: StateFlow<DiagnosticSnapshot> = _snapshot.asStateFlow()

    fun updateTimestamps(lastHeartbeatAtMs: Long? = null, lastSyncAtMs: Long? = null) {
        val current = _snapshot.value
        _snapshot.value = current.copy(
            lastHeartbeatAtMs = lastHeartbeatAtMs ?: current.lastHeartbeatAtMs,
            lastSyncAtMs = lastSyncAtMs ?: current.lastSyncAtMs,
        )
    }

    suspend fun runProbe(simAvailable: Boolean): DiagnosticSnapshot {
        networkMonitor.refresh()
        val net = networkMonitor.status.value
        val creds = credentialStore.load()
        val now = System.currentTimeMillis()

        if (!api.isConfigured()) {
            val baseState = if (!net.networkAvailable) DiagnosticState.NO_NETWORK else DiagnosticState.DEVICE_NOT_REGISTERED
            val snap = _snapshot.value.copy(
                state = baseState,
                internetAvailable = net.internetAvailable,
                internetValidated = net.internetValidated,
                backendHealthy = false,
                apiAuthenticated = false,
                deviceRegistered = creds != null,
                lastError = "Backend not configured. Set MAYGAM_BACKEND_URL when building APK.",
                checkedAtMs = now,
                latencyMs = null,
            )
            _snapshot.value = snap
            return snap
        }

        if (!net.networkAvailable || !net.internetAvailable) {
            val state = networkMonitor.baseDiagnosticState(net)
            val snap = _snapshot.value.copy(
                state = state,
                internetAvailable = net.internetAvailable,
                internetValidated = net.internetValidated,
                backendHealthy = false,
                apiAuthenticated = if (creds == null) false else null,
                deviceRegistered = creds != null,
                lastError = if (state == DiagnosticState.NO_NETWORK) "No active network interface" else "Local network has no internet route",
                checkedAtMs = now,
                latencyMs = null,
            )
            _snapshot.value = snap
            return snap
        }

        val startMs = System.currentTimeMillis()
        val healthError = runCatching { api.healthCheck() }.exceptionOrNull()
        val latency = System.currentTimeMillis() - startMs

        if (healthError != null) {
            val (state, msg) = DiagnosticClassifier.classifyFailure(net, creds != null, healthError)
            val snap = _snapshot.value.copy(
                state = state,
                internetAvailable = net.internetAvailable,
                internetValidated = net.internetValidated,
                backendHealthy = false,
                apiAuthenticated = null,
                deviceRegistered = creds != null,
                lastError = msg,
                checkedAtMs = now,
                latencyMs = latency,
            )
            _snapshot.value = snap
            return snap
        }

        if (creds == null) {
            val snap = _snapshot.value.copy(
                state = DiagnosticState.DEVICE_NOT_REGISTERED,
                internetAvailable = net.internetAvailable,
                internetValidated = net.internetValidated,
                backendHealthy = true,
                apiAuthenticated = false,
                deviceRegistered = false,
                lastError = "Backend is reachable, waiting for Direct Connect pairing",
                checkedAtMs = now,
                latencyMs = latency,
            )
            _snapshot.value = snap
            return snap
        }

        val authError = runCatching { api.heartbeat(creds.token, simAvailable = simAvailable) }.exceptionOrNull()
        val (finalState, errMsg) = DiagnosticClassifier.classifyFailure(net, true, authError)
        val snap = _snapshot.value.copy(
            state = finalState,
            internetAvailable = net.internetAvailable,
            internetValidated = net.internetValidated,
            backendHealthy = true,
            apiAuthenticated = authError == null,
            deviceRegistered = true,
            lastHeartbeatAtMs = if (authError == null) now else _snapshot.value.lastHeartbeatAtMs,
            lastError = errMsg,
            checkedAtMs = now,
            latencyMs = latency,
        )
        _snapshot.value = snap
        return snap
    }
}
