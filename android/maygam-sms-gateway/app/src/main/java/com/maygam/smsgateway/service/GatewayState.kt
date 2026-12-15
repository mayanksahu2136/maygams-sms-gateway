package com.maygam.smsgateway.service

import com.maygam.smsgateway.core.DiagnosticState
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

enum class GatewayStatus { STOPPED, CONNECTING, CONNECTED, RECONNECTING, OFFLINE, ERROR }

/** One SMS request for immediate activity feed. Contains a masked number and no message body. */
data class HistoryItem(
    val requestId: String,
    val maskedRecipient: String,
    val status: String,
    val reason: String?,
    val segmentCount: Int = 1,
    val simSlotUsed: Int? = null,
    val timestamp: Long,
)

data class GatewayUiState(
    val status: GatewayStatus = GatewayStatus.STOPPED,
    val diagnosticState: DiagnosticState = DiagnosticState.DEVICE_NOT_REGISTERED,
    val statusMessage: String = "Gateway paused",
    val internetOnline: Boolean = false,
    val internetValidated: Boolean = false,
    val backendConnected: Boolean = false,
    val sentCount: Int = 0,
    val deliveredCount: Int = 0,
    val failedCount: Int = 0,
    val pendingCount: Int = 0,
    val droppedReports: Int = 0,
    val lastHeartbeatAtMs: Long? = null,
    val lastSyncAtMs: Long? = null,
    val lastError: String? = null,
    val history: List<HistoryItem> = emptyList(),
)

/** Process-wide state shared by the foreground service, workers and Compose UI. */
object GatewayState {
    private val _state = MutableStateFlow(GatewayUiState())
    val state: StateFlow<GatewayUiState> = _state.asStateFlow()

    fun edit(transform: (GatewayUiState) -> GatewayUiState) {
        _state.update(transform)
    }
}
